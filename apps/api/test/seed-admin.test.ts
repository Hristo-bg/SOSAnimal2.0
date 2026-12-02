import { isValidEik } from '@sos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/db';
import { ADMIN_EMAIL, adminPassword, isLocal, seedAdmin } from '../src/db/seed-admin';
import { makeApp } from './helpers';

const LOCAL = { DATABASE_URL: 'pglite://memory' };
const PROD = { NODE_ENV: 'production', DATABASE_URL: 'postgres://db.example.neon.tech/sos', SEED_ADMIN_PASSWORD: 'a long production passphrase' };

let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => void (t = await makeApp({ databaseUrl: 'pglite://memory', superAdmin: null })));
afterAll(() => t.app.close());

describe('seed:admin', () => {
  it('creates a login that works straight away, and can be repeated', async () => {
    expect((await seedAdmin(t.deps.db, LOCAL)).outcome).toBe('created');
    expect((await seedAdmin(t.deps.db, LOCAL)).outcome).toBe('updated');

    const res = await t.call('POST', '/auth/login', { email: 'Admin@SOS-Animal.BG', password: 'SosAdmin!2026#BG' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: ADMIN_EMAIL, displayName: 'SOS Animal Admin', role: 'super_admin', emailVerified: true, policyRequired: false });

    const token = res.body.accessToken;
    const queue = (await t.call('GET', '/signals', undefined, token)).body.items;
    expect(queue.map((s: { condition: string; oblast: string }) => `${s.condition} ${s.oblast}`).sort()).toEqual(['distressed BG-03', 'distressed BG-16', 'wounded BG-22']);
    const photo = await t.call('GET', `/signals/${queue[0].id}/photos/${queue[0].thumbId}`, undefined, token);
    expect(photo.headers['content-type']).toBe('image/webp');
    expect(photo.raw.rawPayload.toString('latin1', 8, 12)).toBe('WEBP');
    const orgs = (await t.call('GET', '/admin/orgs?status=verified', undefined, token)).body.items;
    expect(orgs).toHaveLength(1);
    expect(isValidEik(orgs[0].eik)).toBe(true);

    const [row] = await t.deps.db.withCtx({ role: 'system' }, async (tx) =>
      (await tx.execute<{ password_hash: string }>(`select password_hash from users where email_normalized = '${ADMIN_EMAIL}'`)).rows
    );
    expect(row!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it('has no default password outside local development', () => {
    expect(isLocal({ DATABASE_URL: 'postgres://u@localhost:5432/sos' })).toBe(true);
    expect(isLocal({ DATABASE_URL: 'postgres://u@db.example.neon.tech/sos' })).toBe(false);
    expect(isLocal({ NODE_ENV: 'production' })).toBe(false);
    expect(() => adminPassword({ NODE_ENV: 'production' })).toThrow('required');
    expect(() => adminPassword({ DATABASE_URL: 'postgres://u@db.example.neon.tech/sos' })).toThrow('required');
    expect(() => adminPassword({ ...PROD, SEED_ADMIN_PASSWORD: 'SosAdmin!2026#BG' })).toThrow('public');
    expect(() => adminPassword({ SEED_ADMIN_PASSWORD: 'short' })).toThrow('12');
  });

  it('in production adds no demo data, accepts no rules and never overwrites', async () => {
    const db = await openDb('pglite://memory');
    expect((await seedAdmin(db, PROD)).outcome).toBe('created');
    expect((await seedAdmin(db, { ...PROD, SEED_ADMIN_PASSWORD: 'another long passphrase' })).outcome).toBe('unchanged');
    const rows = await db.withCtx({ role: 'system' }, async (tx) => ({
      signals: (await tx.execute('select 1 from signals')).rows.length,
      accepted: (await tx.execute<{ v: string | null }>('select accepted_policy_version as v from users')).rows
    }));
    expect(rows).toEqual({ signals: 0, accepted: [{ v: null }] });
    await db.close();
  });

  it('in production refuses to promote an account someone else registered', async () => {
    const db = await openDb('pglite://memory');
    await db.withCtx({ role: 'system' }, (tx) =>
      tx.execute(`insert into users (email_normalized, display_name, display_name_normalized, password_hash) values ('${ADMIN_EMAIL}', 'Squatter', 'squatter', 'x')`)
    );
    await expect(seedAdmin(db, PROD)).rejects.toThrow('ordinary account');
    await db.close();
  });
});
