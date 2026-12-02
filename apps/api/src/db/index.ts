import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import { CURRENT_POLICY_VERSION, OBLASTS, POLICIES } from '@sos/shared';
import * as schema from './schema';

type Database = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Ctx = { role: 'system' | 'super_admin' | 'citizen' | 'org'; userId?: string; orgId?: string | null };

export const SYSTEM: Ctx = { role: 'system' };
const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export async function setCtx(tx: Tx, ctx: Ctx) {
  await tx.execute(
    sql`select set_config('app.role', ${ctx.role}, true), set_config('app.user_id', ${ctx.userId ?? ''}, true), set_config('app.org_id', ${ctx.orgId ?? ''}, true)`
  );
}

export async function openDb(url: string) {
  let db: Database;
  let close: () => Promise<void>;

  if (url.startsWith('pglite://')) {
    const path = url.slice('pglite://'.length);
    if (path !== 'memory') mkdirSync(path, { recursive: true });
    const client = path === 'memory' ? new PGlite() : new PGlite(path);
    const lite = drizzlePglite(client, { schema });
    await migratePglite(lite, { migrationsFolder });
    db = lite as unknown as Database;
    close = () => client.close();
  } else {
    const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 10_000, statement_timeout: 15_000 });
    // An idle client dropped by the server must not crash the process.
    pool.on('error', () => {});
    db = drizzlePg(pool, { schema });
    await migratePg(db, { migrationsFolder });
    close = () => pool.end();
  }

  /** The only way to query: one transaction, role sos_app, RLS context set. Never nest calls. */
  function withCtx<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`set local role sos_app`);
      await setCtx(tx, ctx);
      return fn(tx);
    });
  }

  await withCtx(SYSTEM, async (tx) => {
    await tx.insert(schema.oblasts).values(OBLASTS.map((o) => ({ code: o.code, nameBg: o.bg, nameEn: o.en }))).onConflictDoNothing();
    await tx
      .insert(schema.municipalities)
      .values(OBLASTS.flatMap((o) => o.municipalities.map((m) => ({ oblastCode: o.code, nameBg: m.bg, nameEn: m.en }))))
      .onConflictDoNothing();
    await tx
      .insert(schema.policyVersions)
      .values({ version: CURRENT_POLICY_VERSION, summaryBg: POLICIES.bg.rules.join('\n'), summaryEn: POLICIES.en.rules.join('\n') })
      .onConflictDoNothing();
    await tx.insert(schema.systemSettings).values({ id: 1, currentPolicyVersion: CURRENT_POLICY_VERSION }).onConflictDoNothing();
  });

  return { withCtx, close, ping: () => db.execute(sql`select 1`), raw: db };
}

export type Db = Awaited<ReturnType<typeof openDb>>;
