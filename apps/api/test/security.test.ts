import { randomUUID } from 'node:crypto';
import { connect, type AddressInfo } from 'node:net';
import { SignJWT, UnsecuredJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { decrypt, encrypt, totpCode, totpStep } from '../src/crypto';
import { verificationMail } from '../src/email';
import { findOAuthUser, linkOAuthIdentity } from '../src/oauth';
import { PASSWORD, makeApp, testConfig } from './helpers';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => void (t = await makeApp()));
afterAll(() => t.app.close());

const system = <T extends Record<string, unknown>>(query: string) =>
  t.deps.db.withCtx({ role: 'system' }, async (tx) => (await tx.execute<T>(query)).rows);

describe('tokens and passwords', () => {
  it('stores argon2id hashes only', async () => {
    const user = await t.newUser();
    const [row] = await system<{ password_hash: string }>(`select password_hash from users where id = '${user.user.id}'`);
    expect(row!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it('answers unknown account and wrong password identically', async () => {
    const user = await t.newUser();
    const a = await t.call('POST', '/auth/login', { email: user.email, password: 'wrong password here' });
    const b = await t.call('POST', '/auth/login', { email: 'nobody@sos.test', password: 'wrong password here' });
    expect([a.status, a.body]).toEqual([b.status, b.body]);
  });

  it('rejects unsigned, wrong-algorithm and expired JWTs', async () => {
    const user = await t.newUser();
    const key = testConfig().jwtSecret;
    const claims = () => ({ sub: user.user.id, iss: 'sos-animal', exp: Math.floor(Date.now() / 1000) + 60 });
    const none = new UnsecuredJWT(claims()).encode();
    const hs512 = await new SignJWT(claims()).setProtectedHeader({ alg: 'HS512' }).sign(new Uint8Array(64).fill(1));
    const expired = await new SignJWT({ ...claims(), exp: 1 }).setProtectedHeader({ alg: 'HS256' }).sign(key);
    for (const bad of [none, hs512, expired]) expect((await t.call('GET', '/auth/me', undefined, bad)).status).toBe(401);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const user = await t.newUser();
    const next = await t.call('POST', '/auth/refresh', { refreshToken: user.refresh });
    expect(next.status).toBe(200);
    expect((await t.call('POST', '/auth/refresh', { refreshToken: user.refresh })).status).toBe(401);
    expect((await t.call('POST', '/auth/refresh', { refreshToken: next.body.refreshToken })).status).toBe(401);
  });

  it('2FA codes cannot be replayed and five misses lock the account', async () => {
    const user = await t.newUser();
    const { secret } = (await t.call('POST', '/auth/2fa/setup', {}, user.token)).body;
    const [stored] = await system<{ totp_secret_enc: string }>(`select totp_secret_enc from users where id = '${user.user.id}'`);
    expect(stored!.totp_secret_enc).not.toContain(secret);

    const step = totpStep();
    expect((await t.call('POST', '/auth/2fa/enable', { code: totpCode(secret, step - 1) }, user.token)).status).toBe(200);
    const login = (totp?: string) => t.call('POST', '/auth/login', { email: user.email, password: PASSWORD, totp });
    expect((await login()).body.error).toBe('totp_required');
    expect((await login(totpCode(secret, step - 1))).body.error).toBe('totp_invalid'); // replay
    expect((await login(totpCode(secret, step))).status).toBe(200);

    const wrong = totpCode(secret, step + 100);
    for (let i = 0; i < 5; i++) await login(wrong);
    expect((await login(totpCode(secret, step + 1))).body.error).toBe('locked');
  });

  it('AES-GCM detects tampering and row swapping', () => {
    const key = testConfig().encryptionKey;
    const sealed = encrypt('secret', key, 'user-1');
    expect(decrypt(sealed, key, 'user-1')).toBe('secret');
    expect(() => decrypt(sealed, key, 'user-2')).toThrow();
    const flipped = Buffer.from(sealed, 'base64');
    flipped[flipped.length - 1]! ^= 1;
    expect(() => decrypt(flipped.toString('base64'), key, 'user-1')).toThrow();
  });

  it('links OAuth identities by immutable subject, never by email', async () => {
    const user = await t.newUser();
    const claims = { provider: 'ms', tenantId: 'tenant-a', subject: randomUUID(), email: user.email, email_verified: true };
    await t.deps.db.withCtx({ role: 'system' }, async (tx) => {
      expect(await findOAuthUser(tx, claims)).toBeNull(); // same email, not linked
      await linkOAuthIdentity(tx, user.user.id, claims);
      expect(await findOAuthUser(tx, claims)).toBe(user.user.id);
      expect(await findOAuthUser(tx, { ...claims, tenantId: 'tenant-b' })).toBeNull();
      await expect(findOAuthUser(tx, { ...claims, email_verified: 'true' })).rejects.toThrow();
    });
  });
});

describe('input and transport', () => {
  it('rejects homograph and invisible characters', async () => {
    const base = { email: `h-${randomUUID()}@sos.test`, password: PASSWORD, acceptPolicies: true, policyVersion: (await t.call('GET', '/public/policies')).body.version };
    for (const displayName of ['pаypal', 'ad​min', 'ab‮cd']) {
      expect((await t.call('POST', '/auth/register', { ...base, displayName })).status).toBe(400);
    }
  });

  it('enforces unique canonical display names', async () => {
    const policyVersion = (await t.call('GET', '/public/policies')).body.version;
    const name = `Maria ${randomUUID().slice(0, 8)}`;
    const register = (displayName: string) =>
      t.call('POST', '/auth/register', { email: `n-${randomUUID()}@sos.test`, password: PASSWORD, acceptPolicies: true, policyVersion, displayName });
    expect((await register(name)).status).toBe(202);
    expect((await register(`  ${name.toUpperCase()} `)).body.error).toBe('already_registered');
  });

  it('answers a taken name the same whether or not the email exists', async () => {
    const existing = await t.newUser();
    const policyVersion = (await t.call('GET', '/public/policies')).body.version;
    const taken = (await t.newUser()).user.displayName;
    const register = (email: string) => t.call('POST', '/auth/register', { email, password: PASSWORD, acceptPolicies: true, policyVersion, displayName: taken });
    const known = await register(existing.email);
    const unknown = await register(`x-${randomUUID()}@sos.test`);
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
    expect(known.status).toBe(409);
  });

  it('answers malformed ids and cursors without a server error', async () => {
    const admin = await t.admin();
    expect((await t.call('POST', `/admin/signals/${'-'.repeat(36)}/reject`, { reason: 'x1' }, admin)).status).toBe(404);
    const cursor = Buffer.from(`2020|${'-'.repeat(36)}`).toString('base64url');
    expect((await t.call('GET', `/admin/audit?cursor=${cursor}`, undefined, admin)).status).toBe(400);
  });

  it('limits an account even when its address changes', async () => {
    const limited = await makeApp({ rateLimits: { global: 100, auth: 100, login: 100, scan: 2, signals: 100 } });
    const user = await limited.newUser();
    expect((await limited.upload(user.token)).status).toBe(200);
    expect((await limited.upload(user.token)).status).toBe(200);
    const elsewhere = await limited.app.inject({
      method: 'POST',
      url: '/ai/scan',
      remoteAddress: '198.51.100.7',
      headers: { authorization: `Bearer ${user.token}`, 'content-type': 'multipart/form-data; boundary=x' }
    });
    expect(elsewhere.statusCode).toBe(429);
    await limited.app.close();
  });

  it('redacts secrets and personal data from structured logs', async () => {
    let output = '';
    const logged = await buildApp(testConfig(), { logger: { stream: { write: (line: string) => void (output += line) } } });
    logged.app.get('/log-probe', async (request) => {
      request.log.info({ user: { email: 'private@person.bg', password: 'hunter2-hunter2', refreshToken: 'r-secret' } }, 'probe');
      return {};
    });
    await logged.app.inject({ url: '/log-probe?ticket=ticket-secret', headers: { authorization: 'Bearer header-secret' } });
    await logged.app.close();
    expect(output).toContain('[redacted]');
    for (const secret of ['private@person.bg', 'hunter2', 'r-secret', 'ticket-secret', 'header-secret']) expect(output).not.toContain(secret);
  });

  it('is strict about payload keys and ignores prototype keys', async () => {
    const headers = { 'content-type': 'application/json' };
    const extra = await t.call('POST', '/auth/login', { email: 'a@b.bg', password: 'x', role: 'super_admin' });
    expect(extra.status).toBe(400);
    const poisoned = await t.call('POST', '/auth/login', '{"email":"a@b.bg","password":"x","__proto__":{"a":1},"constructor":{"prototype":{"b":1}}}', undefined, headers);
    expect(poisoned.body.error).toBe('invalid_credentials');
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });

  it('accepts no XML and has no GraphQL or SAML routes', async () => {
    expect((await t.call('POST', '/auth/login', '<x/>', undefined, { 'content-type': 'application/xml' })).status).toBe(415);
    for (const url of ['/graphql', '/saml/acs', '/auth/saml']) expect((await t.call('POST', url, {})).status).toBe(404);
  });

  it('caps JSON bodies', async () => {
    expect((await t.call('POST', '/auth/login', { email: 'a@b.bg', password: 'x'.repeat(70_000) })).status).toBe(413);
  });

  it('marks private responses no-store and caches public ones with an ETag', async () => {
    const user = await t.newUser();
    expect((await t.call('GET', '/auth/me', undefined, user.token)).headers['cache-control']).toBe('no-store');
    const first = await t.call('GET', '/public/oblasts');
    expect(first.headers['cache-control']).toContain('public');
    const second = await t.call('GET', '/public/oblasts', undefined, undefined, { 'if-none-match': String(first.headers.etag) });
    expect(second.status).toBe(304);
  });

  it('compresses large responses', async () => {
    const res = await t.call('GET', '/public/policies', undefined, undefined, { 'accept-encoding': 'br' });
    expect(res.headers['content-encoding']).toBe('br');
  });

  it('never builds links from forwarded headers or trusts X-Forwarded-For', async () => {
    const email = `f-${randomUUID()}@sos.test`;
    await t.call(
      'POST',
      '/auth/register',
      { email, password: PASSWORD, displayName: `Fwd ${randomUUID().slice(0, 8)}`, acceptPolicies: true, policyVersion: (await t.call('GET', '/public/policies')).body.version },
      undefined,
      { 'x-forwarded-host': 'evil.example', 'x-original-url': '/evil', 'x-forwarded-for': '6.6.6.6' }
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(t.deps.mailer.outbox.find((m) => m.to === email)!.text).toContain('http://localhost:5173/#/verify?token=');
    expect(await system(`select 1 as x from audit_logs where ip = '6.6.6.6'`)).toHaveLength(0);
  });

  it('trusts exactly the configured proxy hop, and only from a private peer', async () => {
    const proxied = await buildApp(testConfig({ trustProxyHops: 1 }), { logger: false });
    proxied.app.get('/ip-probe', async (request) => ({ ip: request.ip }));
    const ip = async (remoteAddress: string) =>
      (await proxied.app.inject({ url: '/ip-probe', remoteAddress, headers: { 'x-forwarded-for': '6.6.6.6, 7.7.7.7' } })).json().ip;
    expect(await ip('10.0.0.5')).toBe('7.7.7.7');
    expect(await ip('203.0.113.9')).toBe('203.0.113.9');
    await proxied.app.close();
  });

  it('escapes user text in email HTML', () => {
    expect(verificationMail('a@b.bg', '<img src=x onerror=1>', 'http://x', 'en').html).not.toContain('<img');
  });

  it('rate limits by IP', async () => {
    const limited = await makeApp({ rateLimits: { global: 1e6, auth: 3, login: 100, scan: 100, signals: 100 } });
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await limited.call('POST', '/auth/login', { email: 'a@b.bg', password: 'nope' })).status);
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
    await limited.app.close();
  });

  it('hides internal errors in production', async () => {
    const prod = await makeApp({}, async () => {
      throw new Error('secret internal detail');
    });
    const user = await prod.newUser();
    const hardened = await makeApp({ production: true, databaseUrl: 'pglite://memory' });
    expect((await hardened.call('GET', '/dev/outbox')).status).toBe(404);
    expect((await hardened.call('GET', '/health')).headers['strict-transport-security']).toBeTruthy();
    expect((await prod.upload(user.token)).body.error).toBe('internal');
    await prod.app.close();
    await hardened.app.close();
  });

  it('allows the phone simulator origin in development only', () => {
    const env = { JWT_SECRET: 'x'.repeat(40), ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), SCANNER_SHARED_SECRET: 's' };
    expect(loadConfig(env).allowedOrigins).toContain('http://localhost:8081');
    const production = loadConfig({ ...env, NODE_ENV: 'production', DATABASE_URL: 'postgres://db', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k' });
    expect(production.allowedOrigins).not.toContain('http://localhost:8081');
  });

  it('refuses unsafe production configuration', () => {
    const env = { NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), SCANNER_SHARED_SECRET: 's', DATABASE_URL: 'postgres://db' };
    expect(() => loadConfig(env)).toThrow('console');
    expect(() => loadConfig({ ...env, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k', DATABASE_URL: '' })).toThrow('PGlite');
  });

  it('rejects ambiguous HTTP framing and sets connection timeouts', async () => {
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as AddressInfo;
    const raw = (headers: string) =>
      new Promise<string>((resolve) => {
        let data = '';
        const socket = connect(port, '127.0.0.1', () => socket.write(`POST /auth/login HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${headers}\r\n\r\n{}`));
        socket.on('data', (chunk) => (data += chunk));
        socket.on('close', () => resolve(data));
      });
    expect(await raw('Content-Length: 2\r\nContent-Length: 3')).toMatch(/^HTTP\/1\.1 400/);
    expect(await raw('Content-Length: 2\r\nTransfer-Encoding: chunked')).toMatch(/^HTTP\/1\.1 400/);
    expect(t.app.server.requestTimeout).toBe(30_000);
    expect(t.app.server.keepAliveTimeout).toBe(65_000);
  });
});
