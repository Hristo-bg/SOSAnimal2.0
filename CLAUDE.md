# SOS Animal (Bulgaria)

Animal emergency reporting and rescue dispatch. Citizens report from Android; verified rescue organisations claim from the desktop app.

## Layout
- `packages/shared` — types, `.strict()` Zod schemas, oblasts, i18n (bg/en), policies. TS source, no build step.
- `apps/api` — Fastify + Drizzle. PostgreSQL (Neon later) or embedded PGlite. Run with `tsx`.
- `services/ai-scanner` — FastAPI + Pillow. `AI_PROVIDER=mock|anthropic|gemini|openai`.
- `apps/desktop` (Electron), `apps/web` (public site), `apps/mobile` (Expo Android).

## Commands
- `pnpm setup:env` once, then `pnpm dev` (API + web). `pnpm dev:scanner`, `pnpm dev:desktop`, `pnpm dev:mobile`.
- `pnpm check` = lint + typecheck + tests. Scanner: `pnpm test:scanner`.
- `pnpm dev:setup` (env + admin), `pnpm seed:admin` (API stopped), `pnpm web:dev`, `pnpm mobile:emulator`, `pnpm mobile:sim`.
- Mobile device access lives in `src/platform.ts`; `platform.web.ts` exists only for the browser simulator.

## Rules
- Every DB access goes through `db.withCtx()`. It drops to role `sos_app`; a query outside it bypasses RLS.
- New table: GRANT to `sos_app`, ENABLE + FORCE ROW LEVEL SECURITY, policies (add a new migration with `pnpm --filter @sos/api db:generate`). New view: `WITH (security_invoker = true)`.
- Never `Math.random()` in api/shared. Every request body is a `.strict()` Zod schema from shared.
- User-visible strings live in `packages/shared/src/i18n.ts`, in both bg and en.
- Local-only for now: no `git push`, no `gh`, no external accounts.

## Checklists
`/sos-security-audit`, `/sos-production-guard`, `/ui-unslop-bulgaria`, `/android-apk-ci`, `/figma-deck-builder`.
