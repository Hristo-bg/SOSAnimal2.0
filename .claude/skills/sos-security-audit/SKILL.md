---
name: sos-security-audit
description: Audit SOS Animal against the 20 pen-test protections. Use after changing auth, routes, DB, uploads, WebSocket or Electron code.
---
For each item find the code AND the test that proves it. Report PASS or GAP with file:line. Fix gaps, then run `pnpm check`.

1. HTTP/2 Rapid Reset: request, keep-alive and connection timeouts set; proxy limits documented (CVE-2023-44487).
2. Argon2id only; password 12..128 bytes; never concatenate username with password.
3. No SAML routes, no XML SSO parser.
4. OAuth: match on (provider, tenant, subject), require email_verified === true, never link by email alone.
5. No GraphQL.
6. 2FA codes single-use (`last_used_totp_step` via UPDATE ... RETURNING), 5-attempt lockout.
7. No nested-quantifier regex; length caps abort before pattern checks.
8. JWT algorithm pinned on sign and verify; 15 min access; rotating hashed refresh tokens.
9. Strict HTTP parsing; duplicate Content-Length and CL+TE rejected.
10. No reflection of X-Forwarded-Host or X-Original-URL; `Cache-Control: no-store` on private routes.
11. `trustProxy` = exact hop count; never read X-Forwarded-For by hand.
12. FORCE RLS on all tables; all views `security_invoker = true`; SQL test proves it.
13. Only `crypto.randomBytes/randomUUID`; ESLint bans Math.random.
14. `timingSafeEqual` for secrets; equal work on failed and successful login.
15. AES-256-GCM for encrypted columns; no CBC.
16. `.strict()` payloads; strip `__proto__`, `constructor`, `prototype`; frozen config.
17. No unescaped user strings in HTML.
18. No XML or SVG uploads; images re-encoded pixel by pixel.
19. WebSocket: Origin allowlist + single-use short-lived ticket; no cookies.
20. NFKC + trim + lowercase; reject zero-width, bidi, mixed-script; unique on canonical value.
