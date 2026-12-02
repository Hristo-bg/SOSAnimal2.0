---
name: sos-production-guard
description: Verify the 20 production and reliability protections. Use before a release or after changing API, queries or client networking.
---
For each item report PASS or GAP with file:line. Fix gaps.

1. Tiered rate limits per IP and per user on /auth/*, /ai/scan, /signals.
2. JSON body limit; max 3 photos per signal; per-user daily signal and scan limits.
3. Daily AI budget and call cap in system_settings, reserved atomically before the vision call.
4. Central error handler, no stack traces in production; React ErrorBoundaries.
5. Loading states; actions disabled while pending (Android, desktop, web).
6. Actionable empty states.
7. Retry with exponential backoff; offline draft queue on Android.
8. AbortController timeouts: 10 s standard, 25 s AI scan.
9. Idempotency-Key table + nearby / 30-minute duplicate check.
10. processed_webhook_events scaffold.
11. Column projections; no N+1.
12. Indexes: signals(status, oblast, created_at desc), (lat,lng), reporter, claiming org, unique normalized email.
13. Cursor pagination on feeds and admin logs.
14. gzip/brotli; WebP.
15. 5 MB upload cap; magic-byte validation.
16. ETag/TTL cache on oblasts and verified organisation directory.
17. /health and /ready; docs/operations.md.
18. Pino JSON logs with redaction.
19. 10 parallel claims: exactly one wins.
20. scripts/test-backup-restore.sh; docs/backup-restore.md.
