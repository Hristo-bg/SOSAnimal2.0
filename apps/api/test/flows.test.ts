import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { LIMITS } from '@sos/shared';
import { signAccessToken } from '../src/crypto';
import { HttpError } from '../src/http';
import { unbilled } from '../src/scanner';
import { PASSWORD, makeApp, testConfig, triage } from './helpers';

let t: Awaited<ReturnType<typeof makeApp>>;
let admin: string;
beforeAll(async () => {
  t = await makeApp();
  admin = await t.admin();
});
afterAll(() => t.app.close());

describe('registration and verification', () => {
  it('blocks unverified users; the token is single use', async () => {
    const email = `new-${randomUUID()}@sos.test`;
    const body = { email, password: PASSWORD, displayName: `Nova ${randomUUID().slice(0, 8)}`, acceptPolicies: true, policyVersion: (await t.call('GET', '/public/policies')).body.version };
    expect((await t.call('POST', '/auth/register', body)).status).toBe(202);
    expect((await t.call('POST', '/auth/login', { email, password: PASSWORD })).body.error).toBe('email_unverified');

    const [row] = await t.deps.db.withCtx({ role: 'system' }, async (tx) =>
      (await tx.execute<{ id: string }>(`select id from users where email_normalized = '${email}'`)).rows
    );
    const forged = await signAccessToken(row!.id, testConfig().jwtSecret);
    expect((await t.call('GET', '/signals', undefined, forged)).body.error).toBe('email_unverified');

    const token = t.mailToken(email);
    expect((await t.call('POST', '/auth/verify-email', { token })).status).toBe(200);
    expect((await t.call('POST', '/auth/verify-email', { token })).body.error).toBe('invalid_token');

    // A second registration for the same address answers identically and sends nothing.
    const sent = t.deps.mailer.outbox.length;
    const again = await t.call('POST', '/auth/register', { ...body, email: email.toUpperCase(), displayName: `Other ${randomUUID().slice(0, 8)}` });
    expect(again.status).toBe(202);
    expect(t.deps.mailer.outbox).toHaveLength(sent);
  });

  it('exposes the dev outbox', async () => {
    expect((await t.call('GET', '/dev/outbox')).status).toBe(200);
  });
});

describe('signal lifecycle', () => {
  it('scan, submit, dedupe, claim, resolve', async () => {
    const reporter = await t.newUser();
    const body = await t.signalBody(reporter.token);
    const key = randomUUID();
    const created = await t.submit(reporter.token, body, key);
    expect(created.status).toBe(201);
    const id = created.body.id;
    expect((await t.submit(reporter.token, body, key)).body.id).toBe(id);
    expect((await t.submit(reporter.token, { ...body, description: 'changed' }, key)).body.error).toBe('idempotency_conflict');

    const nearby = await t.signalBody(reporter.token, { lat: body.lat, lng: body.lng });
    expect((await t.submit(reporter.token, nearby)).body.error).toBe('duplicate_signal');
    expect((await t.submit(reporter.token, { ...nearby, confirmDuplicate: true })).status).toBe(201);

    const page1 = await t.call('GET', '/signals?limit=1', undefined, reporter.token);
    const page2 = await t.call('GET', `/signals?limit=1&cursor=${page1.body.nextCursor}`, undefined, reporter.token);
    expect(page2.body.items[0].id).toBe(id);
    expect(page2.body.items[0].thumbId).toBe(body.scanIds[0]);
    expect(page2.body.nextCursor).toBeNull();

    const pending = await t.newOrg(admin, false);
    expect((await t.call('POST', `/signals/${id}/claim`, {}, pending.token)).body.error).toBe('org_not_verified');
    expect((await t.call('POST', `/admin/orgs/${pending.orgId}/review`, { decision: 'verified', eikChecked: false }, admin)).status).toBe(400);
    expect((await t.call('POST', `/signals/${id}/claim`, {}, reporter.token)).status).toBe(403);

    const org = await t.newOrg(admin);
    const other = await t.newOrg(admin);
    const before = await t.call('GET', `/signals/${id}`, undefined, org.token);
    expect(before.body.contactPhone).toBeNull();
    expect((await t.call('POST', `/signals/${id}/claim`, {}, org.token)).status).toBe(200);
    expect((await t.call('GET', `/signals/${id}`, undefined, org.token)).body.contactPhone).toBe('+359888123456');
    expect((await t.call('GET', `/signals/${id}`, undefined, other.token)).status).toBe(404);
    // "mine" is what this account reported, not the organisation's queue.
    expect((await t.call('GET', '/signals?mine=true', undefined, org.token)).body.items).toEqual([]);
    expect((await t.call('POST', `/signals/${id}/status`, { status: 'RESOLVED' }, other.token)).status).toBe(404);

    expect((await t.call('POST', `/signals/${id}/status`, { status: 'EN_ROUTE' }, org.token)).status).toBe(200);
    expect((await t.call('POST', `/signals/${id}/logs`, { note: 'Team on site' }, org.token)).status).toBe(201);
    expect((await t.call('POST', `/signals/${id}/status`, { status: 'RESOLVED', note: 'Taken to the clinic' }, org.token)).status).toBe(200);

    const detail = await t.call('GET', `/signals/${id}`, undefined, reporter.token);
    expect(detail.body.status).toBe('RESOLVED');
    expect(detail.body.logs).toHaveLength(4);
    const photo = await t.call('GET', `/signals/${id}/photos/${detail.body.photoIds[0]}`, undefined, reporter.token);
    expect(photo.headers['content-type']).toBe('image/webp');

    const stats = await t.call('GET', '/public/stats');
    expect(stats.body.resolved).toBeGreaterThanOrEqual(1);
    expect((await t.call('GET', '/public/orgs')).body.items.some((o: { id: string }) => o.id === org.orgId)).toBe(true);
  });

  it('release returns the case; suspension does too', async () => {
    const reporter = await t.newUser();
    const org = await t.newOrg(admin);
    const id = await t.newSignal(reporter.token);
    await t.call('POST', `/signals/${id}/claim`, {}, org.token);
    expect((await t.call('POST', `/signals/${id}/status`, { status: 'PENDING', note: 'no vehicle' }, org.token)).status).toBe(200);
    await t.call('POST', `/signals/${id}/claim`, {}, org.token);
    await t.call('POST', `/admin/orgs/${org.orgId}/review`, { decision: 'suspended', eikChecked: false }, admin);
    expect((await t.call('GET', `/signals/${id}`, undefined, reporter.token)).body.status).toBe('PENDING');
    expect((await t.call('GET', '/signals', undefined, org.token)).body.items).toEqual([]);
  });

  it('flags points outside Bulgaria and lets an admin reject a false report', async () => {
    const reporter = await t.newUser();
    const res = await t.submit(reporter.token, await t.signalBody(reporter.token, { lat: 48.85, lng: 2.35 + Number(`0.${Date.now() % 100000}`) }));
    expect(res.body.outsideBulgaria).toBe(true);
    expect((await t.call('POST', `/admin/signals/${res.body.id}/reject`, { reason: 'prank' }, reporter.token)).status).toBe(403);
    expect((await t.call('POST', `/admin/signals/${res.body.id}/reject`, { reason: 'prank' }, admin)).status).toBe(200);
    const audit = await t.call('GET', '/admin/audit?limit=2', undefined, admin);
    expect(audit.body.items[0].action).toBe('signal.rejected');
    expect(audit.body.nextCursor).toBeTruthy();
  });

  it('filters by condition and reports seven days of intake to administrators only', async () => {
    const reporter = await t.newUser();
    await t.newSignal(reporter.token, { condition: 'dead' });
    const dead = (await t.call('GET', '/signals?condition=dead', undefined, reporter.token)).body.items;
    expect(dead).toHaveLength(1);
    expect((await t.call('GET', '/signals?condition=wounded', undefined, reporter.token)).body.items).toHaveLength(0);

    const stats = await t.call('GET', '/admin/stats/daily', undefined, admin);
    expect(stats.body.items).toHaveLength(7);
    expect(stats.body.items.at(-1).signals).toBeGreaterThanOrEqual(1);
    expect(stats.body.items.at(-1).scans).toBeGreaterThanOrEqual(1);
    expect((await t.call('GET', '/admin/stats/daily', undefined, reporter.token)).status).toBe(403);
  });

  it('adds a rescuer to a verified organisation', async () => {
    const org = await t.newOrg(admin);
    const person = await t.newUser();
    expect((await t.call('POST', '/org/members', { email: person.email }, org.token)).status).toBe(201);
    expect((await t.call('GET', '/auth/me', undefined, person.token)).body.role).toBe('org_rescuer');
  });
});

describe('uploads and AI budget', () => {
  it('rejects wrong types and oversized files before any AI call', async () => {
    const user = await t.newUser();
    const before = t.calls.scans;
    expect((await t.upload(user.token, Buffer.from('<?xml version="1.0"?><svg/>'), 'a.svg', 'image/svg+xml')).status).toBe(415);
    expect((await t.upload(user.token, Buffer.from('GIF89a......'), 'a.jpg')).status).toBe(415);
    const big = Buffer.alloc(LIMITS.maxUploadBytes + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect((await t.upload(user.token, big)).status).toBe(413);
    expect(t.calls.scans).toBe(before);
  });

  it('refuses a report when no animal was recognised', async () => {
    const t2 = await makeApp({}, async () => ({ result: { ...triage, is_animal: false }, image: Buffer.from('x') }));
    const user = await t2.newUser();
    expect((await t2.submit(user.token, await t2.signalBody(user.token))).body.error).toBe('not_animal');
    await t2.app.close();
  });

  it('daily budget breaks the circuit before the provider is called', async () => {
    const user = await t.newUser();
    const original = (await t.call('GET', '/admin/ai-settings', undefined, admin)).body;
    await t.call('PUT', '/admin/ai-settings', { dailyBudgetUsd: 0, dailyCallLimit: 500 }, admin);
    const before = t.calls.scans;
    expect((await t.upload(user.token)).body.error).toBe('budget_exceeded');
    expect(t.calls.scans).toBe(before);
    await t.call('PUT', '/admin/ai-settings', { dailyBudgetUsd: original.dailyBudgetUsd, dailyCallLimit: original.dailyCallLimit }, admin);
    expect((await t.upload(user.token)).status).toBe(200);
  });

  it('does not charge the user or the budget when the scanner was never reached', async () => {
    const down = await makeApp({}, async () => {
      throw unbilled(new HttpError(503, 'scanner_unavailable'));
    });
    const user = await down.newUser();
    const adminToken = await down.admin();
    const calls = async () => (await down.call('GET', '/admin/ai-settings', undefined, adminToken)).body.callsToday as number;
    const before = await calls();
    for (let i = 0; i < LIMITS.dailyScansPerUser + 2; i++) expect((await down.upload(user.token)).body.error).toBe('scanner_unavailable');
    expect(await calls()).toBe(before);
    await down.app.close();
  });

  it('enforces the per-user daily scan limit', async () => {
    const user = await t.newUser();
    for (let i = 0; i < LIMITS.dailyScansPerUser; i++) expect((await t.upload(user.token)).status).toBe(200);
    expect((await t.upload(user.token)).body.error).toBe('daily_limit');
  });
});

describe('live updates', () => {
  it('needs an allowed origin and a single-use ticket', async () => {
    const org = await t.newOrg(admin);
    const reporter = await t.newUser();
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/ws`;
    const ticket = async () => (await t.call('POST', '/auth/ws-ticket', {}, org.token)).body.ticket as string;
    const open = (query: string, origin: string) =>
      new Promise<WebSocket>((resolve, reject) => {
        const socket = new WebSocket(`${url}?ticket=${query}`, { origin });
        socket.on('open', () => resolve(socket));
        socket.on('error', reject);
      });

    await expect(open(await ticket(), 'https://evil.example')).rejects.toThrow('403');
    const used = await ticket();
    const socket = await open(used, 'app://sos');
    await expect(open(used, 'app://sos')).rejects.toThrow('401');

    const message = new Promise<string>((resolve) => socket.once('message', (data) => resolve(String(data))));
    const id = await t.newSignal(reporter.token);
    expect(JSON.parse(await message)).toEqual({ type: 'signal.new', id, status: 'PENDING' });
    socket.close();
  });
});

describe('policy versions', () => {
  // Runs last: publishing a version gates every account.
  it('a new version blocks members until they accept it', async () => {
    const user = await t.newUser();
    const current = (await t.call('GET', '/public/policies')).body.version as string;
    const next = `${Number(current.split('.')[0]) + 1}.0`;
    const publish = { version: next, summaryBg: 'Обновени правила за сигнали.', summaryEn: 'Updated reporting rules.' };
    expect((await t.call('POST', '/admin/policies', publish, admin)).status).toBe(201);
    expect((await t.call('GET', '/signals', undefined, user.token)).body.error).toBe('policy_required');
    expect((await t.login(user.email)).user.policyRequired).toBe(true);
    expect((await t.call('POST', '/auth/accept-policy', { version: current }, user.token)).status).toBe(409);
    expect((await t.call('POST', '/auth/accept-policy', { version: next }, user.token)).body.policyRequired).toBe(false);
    expect((await t.call('GET', '/signals', undefined, user.token)).status).toBe(200);
  });
});
