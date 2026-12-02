// End to end over real HTTP: Node API + Python scanner (mock provider) + embedded Postgres. No accounts needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const API = 'http://127.0.0.1:3911';
const PASSWORD = 'correct horse battery';
const secret = randomBytes(24).toString('base64url');
const env = {
  ...process.env,
  NODE_ENV: 'development',
  DATABASE_URL: 'pglite://memory',
  JWT_SECRET: randomBytes(48).toString('base64url'),
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  SCANNER_SHARED_SECRET: secret,
  SCANNER_URL: 'http://127.0.0.1:8911',
  SUPER_ADMIN_EMAIL: 'admin@sos.local',
  SUPER_ADMIN_PASSWORD: PASSWORD,
  EMAIL_PROVIDER: 'console',
  AI_PROVIDER: 'mock',
  PORT: '3911',
  LOG_LEVEL: 'warn'
};

const venv = resolve('services/ai-scanner/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
assert.ok(existsSync(venv), 'Run "pnpm test:scanner" once to create the Python environment.');

const children = [
  spawn(venv, ['-m', 'uvicorn', 'app:app', '--port', '8911', '--log-level', 'warning'], { cwd: 'services/ai-scanner', env, stdio: ['ignore', 'ignore', 'inherit'] }),
  spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], { cwd: 'apps/api', env, stdio: ['ignore', 'ignore', 'inherit'] })
];
const stop = () => children.forEach((child) => child.kill());

async function waitFor(url) {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`not reachable: ${url}`);
}

async function call(path, { method = 'GET', token, body, headers = {}, expect = 200 } = {}) {
  const isForm = body instanceof FormData;
  const response = await fetch(API + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body && !isForm ? JSON.stringify(body) : body
  });
  const data = await response.json();
  assert.equal(response.status, expect, `${method} ${path}: ${JSON.stringify(data)}`);
  return data;
}

function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height, 90);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

async function register(email, displayName, organization) {
  await call('/auth/register', { method: 'POST', expect: 202, body: { email, password: PASSWORD, displayName, acceptPolicies: true, policyVersion: '1.0', organization } });
  await new Promise((r) => setTimeout(r, 100));
  const mail = (await call('/dev/outbox')).items.find((m) => m.to === email);
  await call('/auth/verify-email', { method: 'POST', body: { token: /token=([\w-]+)/.exec(mail.text)[1] } });
  return call('/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
}

const step = (text) => console.log(`  ok  ${text}`);

try {
  await waitFor('http://127.0.0.1:8911/health');
  await waitFor(`${API}/ready`);
  step('API and scanner are up');

  const citizen = await register('citizen@sos.local', 'Test Citizen');
  step('citizen registered, verified by the emailed token, signed in');

  const form = new FormData();
  form.append('file', new Blob([png(1600, 900)], { type: 'image/png' }), 'animal.png');
  const scan = await call('/ai/scan', { method: 'POST', token: citizen.accessToken, body: form });
  assert.ok(['wounded', 'dead', 'distressed'].includes(scan.result.condition));
  step(`photo scanned by the Python service (mock): ${scan.result.condition}, urgency ${scan.result.urgency_score}`);

  const signal = await call('/signals', {
    method: 'POST',
    token: citizen.accessToken,
    expect: 201,
    headers: { 'idempotency-key': 'e2e-signal-1' },
    body: { condition: 'wounded', lat: 42.6977, lng: 23.3219, oblast: 'BG-22', city: 'София', scanIds: [scan.scanId] }
  });
  step('signal submitted');

  const admin = await call('/auth/login', { method: 'POST', body: { email: 'admin@sos.local', password: PASSWORD } });
  assert.equal(admin.user.policyRequired, true);
  await call('/auth/accept-policy', { method: 'POST', token: admin.accessToken, body: { version: '1.0' } });
  const org = await register('rescue@sos.local', 'Test Rescuer', {
    name: 'Test Rescue Sofia',
    eik: '831650349',
    kind: 'ngo',
    oblast: 'BG-22',
    city: 'София',
    phone: '+359 888 000 000'
  });
  await call(`/admin/orgs/${org.user.organization.id}/review`, { method: 'POST', token: admin.accessToken, body: { decision: 'verified', eikChecked: true } });
  step('organisation verified by the super admin');

  await call(`/signals/${signal.id}/claim`, { method: 'POST', token: org.accessToken, body: {} });
  for (const status of ['EN_ROUTE', 'RESOLVED']) await call(`/signals/${signal.id}/status`, { method: 'POST', token: org.accessToken, body: { status } });
  const detail = await call(`/signals/${signal.id}`, { token: citizen.accessToken });
  assert.equal(detail.status, 'RESOLVED');
  const photo = await fetch(`${API}/signals/${signal.id}/photos/${detail.photoIds[0]}`, { headers: { authorization: `Bearer ${citizen.accessToken}` } });
  assert.equal(Buffer.from(await photo.arrayBuffer()).toString('latin1', 8, 12), 'WEBP');
  step('claimed, en route, resolved; the reporter sees the status and the re-encoded WebP photo');

  console.log('\nEnd to end: PASS');
  stop();
} catch (error) {
  console.error(error);
  stop();
  process.exitCode = 1;
}
