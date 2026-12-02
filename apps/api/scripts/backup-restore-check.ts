// PGlite stand-in for pg_dump/pg_restore: dump the data directory, load it into a new instance, compare.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { openDb } from '../src/db';

const CHECK = `select (select count(*) from oblasts)::int as oblasts, (select count(*) from users)::int as users,
  (select count(*) from pg_policies)::int as policies, (select count(*) from pg_class where relforcerowsecurity)::int as forced_rls`;

const dir = mkdtempSync(join(tmpdir(), 'sos-backup-'));
try {
  const db = await openDb(`pglite://${dir}`);
  await db.withCtx({ role: 'system' }, (tx) =>
    tx.execute(`insert into users (email_normalized, display_name, display_name_normalized, password_hash) values ('b@sos.test', 'Backup', 'backup', 'x')`)
  );
  await db.close();

  const source = new PGlite(dir);
  const before = (await source.query(CHECK)).rows;
  const backup = await source.dumpDataDir('gzip');
  await source.close();

  const restored = new PGlite({ loadDataDir: backup });
  const after = (await restored.query(CHECK)).rows;
  await restored.close();

  assert.deepEqual(after, before);
  assert.deepEqual(after, [{ ...(after[0] as object), oblasts: 28, users: 1 }]);
  console.log('Backup and restore (embedded): PASS', after[0]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
