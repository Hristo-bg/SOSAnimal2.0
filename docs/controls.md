# Security and reliability controls

Result of `/sos-security-audit` and `/sos-production-guard`. Tests: **S** `apps/api/test/security.test.ts`, **F** `flows.test.ts`, **R** `rls.test.ts`, **C** `concurrency.test.ts`, **Sh** `packages/shared/test`, **Py** `services/ai-scanner/tests`, **M** `apps/mobile/test`.

## Security (20)

| # | Control | Code | Proof |
|---|---|---|---|
| 1 | HTTP/2 Rapid Reset limits | `app.ts` timeouts; `docs/operations.md` | S (timeouts). Edge behaviour itself is Render's, not testable here |
| 2 | Argon2id, 12–128 bytes | `crypto.ts`, `schemas.ts` | S, Sh |
| 3 | No SAML / XML SSO | no such code | S (404) |
| 4 | OAuth by immutable subject | `oauth.ts`, `oauth_identities` (no OAuth routes yet) | S |
| 5 | No GraphQL | REST only | S |
| 6 | 2FA single use, lockout | `routes/auth.ts` `consumeTotp`. TOTP only; no email 2FA | S |
| 7 | No ReDoS | capped lengths, linear patterns | review, Sh |
| 8 | Pinned HS256, 15 min, rotating refresh | `crypto.ts`, `routes/auth.ts` | S |
| 9 | No request smuggling | Node strict parser | S (raw sockets) |
| 10 | No cache poisoning | `no-store` default; links from `WEB_URL` | S |
| 11 | Proxy trust | `http.ts` `trustProxies`: private peer + hop cap (Fastify 5.12 ignores a bare hop number) | S. Hop count on Render must be verified after deploy |
| 12 | Forced RLS, invoker views | `drizzle/0001_rls_views.sql`, `db/index.ts` | R |
| 13 | CSPRNG only | `crypto.ts`; ESLint rule | `pnpm lint` |
| 14 | Timing safety | `safeEqual`, dummy hash, `hmac.compare_digest` | S (identical responses); timing not measured |
| 15 | AES-256-GCM | `crypto.ts` | S |
| 16 | Strict payloads, prototype keys | Zod `.strict()`, `stripPoisonKeys` | S, Sh |
| 17 | No template injection | `email.ts` escaping tag; React | S |
| 18 | No XXE / SVG | magic bytes; Pillow re-encode | S, F, Py |
| 19 | WebSocket hijack | Origin allowlist + one-time ticket | F |
| 20 | Unicode canonicalisation | `text.ts`, unique normalized columns | Sh, S |

## Production (20)

| # | Control | Code | Proof |
|---|---|---|---|
| 1 | Rate limits per IP and account | `http.ts`, routes, `context.ts` | S |
| 2 | Body, photo and daily limits | `constants.ts`, routes | S, F, Sh |
| 3 | AI spending breaker | `routes/signals.ts` `reserveBudget`; scanner `DailyCaps` | F, Py |
| 4 | Error handling | `app.ts`; ErrorBoundaries in three apps | S |
| 5 | Loading states | all three UIs | review, screenshots (web, desktop) |
| 6 | Empty states | queue, orgs, audit, site, My signals | review |
| 7 | Backoff, offline queue | `client.ts`, `drafts.ts` | Sh, M |
| 8 | Timeouts 10 s / 25 s | `client.ts` | Sh |
| 9 | Idempotency, duplicates | `routes/signals.ts` | F, C |
| 10 | Webhook table scaffold | `processed_webhook_events` (no payment code) | R |
| 11 | Projections, no N+1 | list and admin queries | review |
| 12 | Indexes | `db/schema.ts` | migration |
| 13 | Cursor pagination | signals, audit. Admin org list is capped at 200, public directory at 500 | F |
| 14 | Compression | brotli/gzip; WebP on phone and scanner | S, Py |
| 15 | 5 MB, magic bytes | API and scanner | F, Py |
| 16 | ETag / TTL | `http.ts` `cached` | S |
| 17 | Health, readiness | `routes/public.ts`, `app.py` | `pnpm e2e` |
| 18 | Redacted logs | `app.ts` | S |
| 19 | 10-way claim race | atomic `UPDATE` | C (run against real PostgreSQL) |
| 20 | Backup and restore | `scripts/test-backup-restore.sh` | embedded path locally; `pg_dump` path only in CI |

## Fixed during the audit

- Registration answered differently for existing emails when a name or EIK was taken (account enumeration).
- A scanner outage would have used up users' daily scans and the AI budget.
- Database errors would have logged query parameters.
- Malformed ids and cursors caused 500 responses.
- No per-account limit on authenticated calls; parallel guesses could pass the 2FA lock; super admin creation could silently do nothing.
- Desktop CSP blocked inlined fonts.
- Android: a refused signal was deleted with its photos.

## Known limits

- One API instance (in-memory rate limits and WebSocket fan-out). Photos are stored in Postgres.
- Retention periods in the privacy policy are not enforced by code; unattached scans are never purged.
- An organisation admin can add any verified citizen account as a rescuer without that person confirming.
- No push notifications when the Android app is closed.
- The desktop renderer is granted two permissions only: notifications and write-only clipboard (for the copy buttons).
- Content security policy: desktop and website load scripts, styles, fonts, images and workers only from themselves. The one
  third party is `tiles.openfreemap.org` (maps), which sees the visitor's IP and the area viewed: name it in the privacy policy.
  Desktop styles need a per-load nonce (`electron/main.cjs`, `public/nonce.js`).
