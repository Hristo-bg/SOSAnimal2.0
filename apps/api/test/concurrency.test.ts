import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp } from './helpers';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => void (t = await makeApp()));
afterAll(() => t.app.close());

describe('simultaneous users', () => {
  it('10 organisations claim one signal and exactly one wins', async () => {
    const admin = await t.admin();
    const reporter = await t.newUser();
    const orgs = [];
    for (let i = 0; i < 10; i++) orgs.push(await t.newOrg(admin));
    const id = await t.newSignal(reporter.token);

    const results = await Promise.all(orgs.map((org) => t.call('POST', `/signals/${id}/claim`, {}, org.token)));
    const winners = results.filter((r) => r.status === 200);
    expect(winners).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.body.error === 'already_claimed')).toHaveLength(9);

    const detail = await t.call('GET', `/signals/${id}`, undefined, reporter.token);
    expect(detail.body.status).toBe('CLAIMED');
    expect(detail.body.logs).toHaveLength(1);
  });

  it('parallel retries with one idempotency key create one signal', async () => {
    const reporter = await t.newUser();
    const body = await t.signalBody(reporter.token);
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => t.submit(reporter.token, body, key)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
  });

  it('two people reporting the same spot at once yield one signal', async () => {
    const [a, b] = [await t.newUser(), await t.newUser()];
    const bodyA = await t.signalBody(a.token);
    const bodyB = await t.signalBody(b.token, { lat: bodyA.lat, lng: bodyA.lng });
    const results = await Promise.all([t.submit(a.token, bodyA), t.submit(b.token, bodyB)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});
