# Backup and restore

## Automated check

```bash
pnpm test:backup                      # embedded database round trip, no server needed
DATABASE_URL=postgres://… RESTORE_DATABASE_URL=postgres://…/empty_db pnpm test:backup
```

The second form runs `pg_dump` / `pg_restore` and compares row counts, policies and forced-RLS tables. CI runs it on every push. `RESTORE_DATABASE_URL` is written to: point it at an empty database.

`pg_dump` needs `--enable-row-security` and `app.role=system` (the script sets both), because the tables force row level security even on their owner.

## Neon point-in-time restore (runbook)

Neon keeps history for the project's restore window (it depends on the plan: check **Settings → Storage** and set it deliberately).

1. **Stop writes**: suspend the API service in Render.
2. Note the last good moment in UTC (audit log, Render logs).
3. Neon console → **Branches** → create a branch from the main branch **at that timestamp**, name it `restore-YYYYMMDD-HHMM`.
4. Verify on the new branch before touching production:
   ```sql
   select count(*), max(created_at) from signals;
   select count(*) from users;
   select count(*) from pg_class where relforcerowsecurity;  -- expect 16
   ```
5. Point `DATABASE_URL` at the branch's direct connection string (or use Neon's **Restore** on the main branch, which keeps a backup branch).
6. Resume the API, check `/ready`, sign in, open the queue.
7. Record what was lost between the restore point and the incident and tell affected organisations.

## Off-site copy

Point-in-time restore does not protect against losing the Neon account or project. Weekly, from a trusted machine:

```bash
PGOPTIONS="-c app.role=system" pg_dump --enable-row-security -Fc "$DATABASE_URL" -f sos-$(date +%F).dump
```

The dump contains personal data. Encrypt it, keep it in the EU, and delete it within the retention period. Never commit it.

Rehearse a restore every quarter.
