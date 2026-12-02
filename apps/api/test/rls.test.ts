import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../src/db';
import { makeApp } from './helpers';

let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => void (t = await makeApp()));
afterAll(() => t.app.close());

const run = (ctx: Ctx, query: ReturnType<typeof sql>) => t.deps.db.withCtx(ctx, async (tx) => (await tx.execute(query)).rows);
const failure = (e: Error & { cause?: Error }) => String(e.cause?.message ?? e.message);

describe('row level security', () => {
  it('is enabled and forced on every table', async () => {
    const { rows } = await t.deps.db.raw.execute(sql`select relname from pg_class c join pg_namespace n on n.oid = relnamespace
      where nspname = 'public' and relkind = 'r' and not (relrowsecurity and relforcerowsecurity)`);
    expect(rows).toEqual([]);
  });

  it('every view is security_invoker', async () => {
    const { rows } = await t.deps.db.raw.execute<{ relname: string; reloptions: string[] | null }>(
      sql`select relname, reloptions from pg_class c join pg_namespace n on n.oid = relnamespace where nspname = 'public' and relkind = 'v'`
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const view of rows) expect(view.reloptions, view.relname).toContain('security_invoker=true');
  });

  it('views and tables hide other people’s rows', async () => {
    const owner = await t.newUser();
    const stranger = await t.newUser();
    const id = await t.newSignal(owner.token);
    const mine: Ctx = { role: 'citizen', userId: owner.user.id };
    const theirs: Ctx = { role: 'citizen', userId: stranger.user.id };

    expect(await run(mine, sql`select id from v_signal_queue where id = ${id}`)).toHaveLength(1);
    expect(await run(theirs, sql`select id from v_signal_queue where id = ${id}`)).toHaveLength(0);
    expect(await run(theirs, sql`select id from signals where id = ${id}`)).toHaveLength(0);
    expect(await run(theirs, sql`select id from scans where signal_id = ${id}`)).toHaveLength(0);
    expect(await run(theirs, sql`select total from v_public_stats`)).toEqual([{ total: 0 }]);
    expect(await run(theirs, sql`select token_hash from email_tokens`)).toHaveLength(0);
    expect(await run(theirs, sql`select id from users`)).toEqual([{ id: stranger.user.id }]);
    expect(await run(theirs, sql`update signals set status = 'REJECTED' where id = ${id} returning id`)).toHaveLength(0);
    expect(await run(theirs, sql`delete from users where id = ${owner.user.id} returning id`)).toHaveLength(0);
    await expect(run(theirs, sql`insert into audit_logs (actor_id, action) values (${owner.user.id}, 'forged')`).catch(failure)).resolves.toContain('row-level security');
    await expect(run(theirs, sql`update users set role = 'super_admin' where id = ${owner.user.id} returning id`)).resolves.toHaveLength(0);
  });

  it('an empty context sees nothing private', async () => {
    const none: Ctx = { role: 'citizen' };
    for (const table of ['users', 'signals', 'scans', 'audit_logs', 'refresh_tokens']) {
      expect(await run(none, sql.raw(`select * from ${table}`)), table).toHaveLength(0);
    }
  });
});
