# SOS Animal (Bulgaria)

Report wounded or endangered animals across Bulgaria. Dispatch verified local rescue teams.

Android app for citizens, Windows app for rescue organisations and administrators, public site, Fastify API on PostgreSQL, and a Python photo scanner. Bulgarian and English.

## Run it locally (no accounts needed)

Needs Node 22+, pnpm 10 (`npm i -g pnpm@10`) and Python 3.11+.

```bash
pnpm install
pnpm dev:setup        # writes .env, creates admin@sos-animal.bg and local demo data
pnpm test:scanner     # first run creates the Python environment
pnpm dev:scanner      # terminal 1, http://localhost:8000
pnpm dev              # terminal 2, API :3000 and site :5173
pnpm dev:desktop      # terminal 3
```

- Database: embedded PostgreSQL (PGlite) in `apps/api/.data`. For a server: `docker compose up -d`, then `DATABASE_URL=postgres://sos:sos@localhost:5432/sos`.
- Email: verification links are printed in the API terminal and listed at `http://localhost:3000/dev/outbox`.
- AI: `AI_PROVIDER=mock` returns invented but deterministic triage.
- Maps (desktop and website) need internet access to `tiles.openfreemap.org`; everything else works offline.
- Photos: Wikimedia Commons, credits in `apps/web/public/images/CREDITS.md`. They are shown in the site footer.
- Administrator: `admin@sos-animal.bg`, development password `SosAdmin!2026#BG` (also `SEED_ADMIN_PASSWORD` in `.env`). Re-run `pnpm seed:admin` with the API stopped to restore it. In production set your own `SEED_ADMIN_PASSWORD`.
- Mobile: `pnpm mobile:emulator` (Android emulator or USB phone), `pnpm mobile:sim` (phone frame in the browser, http://localhost:8090).

Android: `pnpm dev:mobile`, or build an APK with `.claude/skills/android-apk-ci`. The emulator reaches your PC at `http://10.0.2.2:3000`; for a real phone put `EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:3000` in `apps/mobile/.env`. The verification link points at `WEB_URL` (localhost), so open it on the PC.

## Checks

```bash
pnpm check            # lint, typecheck, unit/security/RLS/concurrency tests, UI audit
pnpm test:scanner
pnpm e2e              # real API + real scanner over HTTP
pnpm build
pnpm test:backup
```

Tests use PGlite. PGlite serialises queries, so run against a real server to exercise concurrency: `TEST_DATABASE_URL=postgres://… pnpm test` (use a fresh database).

## Documents

- [Operations and deployment](docs/operations.md)
- [Backup and restore](docs/backup-restore.md)
- [Security and reliability controls](docs/controls.md)
- [Presentation](docs/presentation/index.html) (arrow keys; rebuild with `node scripts/build-deck.mjs`)
