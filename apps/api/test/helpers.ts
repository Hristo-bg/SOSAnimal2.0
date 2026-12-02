import { randomInt, randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { CURRENT_POLICY_VERSION, isValidEik, type AiResult } from '@sos/shared';
import { buildApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import type { Scanner } from '../src/scanner';

export const PASSWORD = 'correct horse battery';
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);

export const triage: AiResult = {
  is_animal: true,
  species: 'dog',
  condition: 'wounded',
  urgency_score: 4,
  observed_signs: ['limping'],
  first_aid_bg: 'Не местете животното.',
  first_aid_en: 'Do not move the animal.',
  confidence: 0.9
};

export const testConfig = (patch: Partial<Config> = {}): Config => ({
  ...loadConfig({
    DATABASE_URL: process.env.TEST_DATABASE_URL || 'pglite://memory',
    JWT_SECRET: 'test-secret-test-secret-test-secret',
    ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    SCANNER_SHARED_SECRET: 'scanner-secret',
    SUPER_ADMIN_EMAIL: 'admin@sos.test',
    SUPER_ADMIN_PASSWORD: PASSWORD
  }),
  rateLimits: { global: 1e6, auth: 1e6, login: 1e6, scan: 1e6, signals: 1e6 },
  ...patch
});

export async function makeApp(patch: Partial<Config> = {}, scanner?: Scanner) {
  const calls = { scans: 0 };
  const fake: Scanner = async () => {
    calls.scans++;
    return { result: triage, image: Buffer.from('RIFF0000WEBPfake') };
  };
  // console.log from the console mail provider is noise here
  console.log = () => {};
  const { app, deps } = await buildApp(testConfig(patch), { scanner: scanner ?? fake, logger: false });
  await app.ready();

  async function call(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
    const response = await app.inject({
      method,
      url,
      payload: body as object | undefined,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }
    });
    const json = !response.headers['content-encoding'] && response.headers['content-type']?.toString().includes('json') && response.body ? response.json() : null;
    return { status: response.statusCode, body: json, headers: response.headers, raw: response };
  }

  const mailToken = (email: string) => /token=([\w-]+)/.exec(deps.mailer.outbox.find((m) => m.to === email)!.text)![1]!;

  async function login(email: string) {
    const res = await call('POST', '/auth/login', { email, password: PASSWORD });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { token: res.body.accessToken as string, refresh: res.body.refreshToken as string, user: res.body.user };
  }

  async function newUser(extra: Record<string, unknown> = {}) {
    const tag = randomUUID().slice(0, 12);
    const email = `u-${tag}@sos.test`;
    const res = await call('POST', '/auth/register', {
      email,
      password: PASSWORD,
      displayName: `User ${tag}`,
      acceptPolicies: true,
      policyVersion: (await call('GET', '/public/policies')).body.version,
      ...extra
    });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect((await call('POST', '/auth/verify-email', { token: mailToken(email) })).status).toBe(200);
    return { email, ...(await login(email)) };
  }

  async function admin() {
    const session = await login('admin@sos.test');
    const version = session.user.policyVersion ?? CURRENT_POLICY_VERSION;
    await call('POST', '/auth/accept-policy', { version }, session.token);
    return session.token;
  }

  async function newOrg(adminToken: string, approve = true) {
    let eik = '';
    const base = String(randomInt(10_000_000, 99_999_999));
    for (let d = 0; d < 10 && !isValidEik(eik); d++) eik = base + d;
    const name = `Rescue ${randomUUID().slice(0, 10)}`;
    const user = await newUser({ organization: { name, eik, kind: 'ngo', oblast: 'BG-22', city: 'Sofia', phone: '+359 888 000 000' } });
    const orgId = user.user.organization.id as string;
    if (approve) {
      const res = await call('POST', `/admin/orgs/${orgId}/review`, { decision: 'verified', eikChecked: true }, adminToken);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    return { ...user, orgId };
  }

  function upload(token: string, content: Buffer = JPEG, filename = 'a.jpg', type = 'image/jpeg') {
    const boundary = 'XBOUNDARY';
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`)
    ]);
    return call('POST', '/ai/scan', payload, token, { 'content-type': `multipart/form-data; boundary=${boundary}` });
  }

  // Random points far apart, so the duplicate check only fires when a test wants it to.
  const point = () => ({ lat: 41.5 + randomInt(0, 20_000) / 10_000, lng: 23 + randomInt(0, 50_000) / 10_000 });

  async function signalBody(token: string, patch: Record<string, unknown> = {}) {
    const scan = await upload(token);
    expect(scan.status, JSON.stringify(scan.body)).toBe(200);
    return { condition: 'wounded', ...point(), oblast: 'BG-22', scanIds: [scan.body.scanId], contactPhone: '+359888123456', ...patch };
  }

  const submit = (token: string, body: unknown, key: string = randomUUID()) => call('POST', '/signals', body, token, { 'idempotency-key': key });

  async function newSignal(token: string, patch: Record<string, unknown> = {}) {
    const res = await submit(token, await signalBody(token, patch));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  }

  return { app, deps, calls, call, login, newUser, newOrg, admin, upload, signalBody, submit, newSignal, mailToken };
}
