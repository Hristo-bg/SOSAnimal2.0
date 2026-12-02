# Operations

## Deploying (first time)

1. **Neon**: create a project in an EU region. Copy the **direct** (non-pooled) connection string with `?sslmode=require`. Migrations run when the API boots and create the `sos_app` role.
2. **GitHub**: create the repository and push (`git remote add origin …`, `git push -u origin main`).
3. **Render**: New → Blueprint → pick the repository. `render.yaml` creates the API, the scanner and the static site.
4. Fill the values Render asks for:

| Variable | Service | Value |
|---|---|---|
| `DATABASE_URL` | API | Neon direct connection string |
| `SCANNER_URL` | API | `https://<scanner>.onrender.com` |
| `WEB_URL` | API | `https://<web>.onrender.com` |
| `ALLOWED_ORIGINS` | API | `https://<web>.onrender.com,app://sos,app://sos-mobile` |
| `RESEND_API_KEY`, `EMAIL_FROM` | API | Resend key and a sender on a verified domain |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | API | First administrator (12+ characters). Enable 2FA after the first sign-in |
| `SEED_ADMIN_PASSWORD` | your terminal, once | Optional alternative: `NODE_ENV=production DATABASE_URL=… SEED_ADMIN_PASSWORD=… pnpm seed:admin` creates `admin@sos-animal.bg` |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` | Scanner | `anthropic` (model optional), or `gemini` / `openai` (model required). `mock` returns invented triage: never use it with real users |
| `VITE_API_URL`, `VITE_GITHUB_REPO` | Web | `https://<api>.onrender.com`, `owner/repo` |

SMTP instead of Resend: `EMAIL_PROVIDER=smtp`, `SMTP_URL=smtps://user:pass@host:465`.

Keep `ENCRYPTION_KEY` safe. Losing or changing it makes stored 2FA secrets unreadable.

## Health and uptime

| Endpoint | Meaning | Use |
|---|---|---|
| API `GET /health` | process is up | uptime monitor, 1 to 5 minute interval |
| API `GET /ready` | database reachable | Render health check; alert if failing |
| Scanner `GET /health` | process is up | Render health check |
| Scanner `GET /ready` | provider and secret configured | check after changing AI settings |

Set up an external monitor (UptimeRobot, Better Stack or similar) on API `/ready` and scanner `/health`, alerting by email. Render's free plan sleeps idle services: the first request can take about a minute and the Android client will queue and retry. Use a paid plan before relying on it for emergencies.

## Logs

The API writes Pino JSON to stdout. Authorization headers, cookies, tokens, passwords, emails and phone numbers are redacted, and query strings are dropped. Search for `"level":50` (errors). The scanner logs provider failures without image data.

Watch for: repeated `verification email failed`, `readiness check failed`, a rise in 429 responses, and `ai.settings` entries in the audit log.

## Limits

| Limit | Value | Where |
|---|---|---|
| Requests per IP per minute | 300 | `apps/api/src/config.ts` |
| Auth per IP per minute / logins per email per 15 min | 30 / 10 | same |
| Scans / signal actions per minute (IP and user) | 10 / 30 | same |
| Scans / signals per user per day | 20 / 10 | `packages/shared/src/constants.ts` |
| AI budget per day | 5 USD, 500 calls | desktop → AI spending |
| Scanner backstop per day | 500 calls, 2,000,000 tokens | scanner env |

The budget reserves `AI_COST_PER_SCAN_USD` per call, including failed ones. It is an estimate: also set a spend limit in the AI provider's console, and compare their invoice with the reserved total after the first week.

Rate-limit counters and WebSocket fan-out live in memory, so run **one** API instance. Before scaling out, move the counters to Redis and the events to Postgres `LISTEN/NOTIFY`.

## HTTP/2 Rapid Reset (CVE-2023-44487)

Render terminates TLS and HTTP/2 at its edge; the Node process speaks HTTP/1.1, so the attack surface is the edge proxy. The API sets `requestTimeout` 30 s, `connectionTimeout` 30 s, `keepAliveTimeout` 65 s and 1000 requests per socket. Keep Node patched. If you put your own proxy in front, use nginx 1.25.3+ with:

```nginx
http2_max_concurrent_streams 128;
keepalive_requests 1000;
limit_conn_zone $binary_remote_addr zone=perip:10m;
limit_req_zone  $binary_remote_addr zone=reqs:10m rate=20r/s;
server { limit_conn perip 50; limit_req zone=reqs burst=40 nodelay; }
```

A CDN or WAF in front (for example Cloudflare) adds its own Rapid Reset protection.

## Proxy hops (do this after the first deploy)

`TRUST_PROXY_HOPS` decides which address counts as the client for rate limits and the audit log. Forwarded headers are believed only when the direct peer is on a private network.

1. Sign in to the desktop app from a connection whose public IP you know.
2. Open the audit log and look at the `user.login` row.
3. If the IP is a proxy address rather than yours, increase the value by one and redeploy. Never set it higher than the number needed: each extra hop lets a client choose its own IP.

## Incidents

- **Flood of false reports**: reject them in the desktop queue; lower the daily AI budget to stop scan spend.
- **Compromised organisation account**: suspend the organisation (open cases return to the queue, live connections close).
- **Leaked `JWT_SECRET`**: rotate it; access tokens die at once. Refresh tokens are opaque and stored hashed; revoke them with `UPDATE refresh_tokens SET revoked_at = now()`.
- **Data protection**: a personal data breach must be reported to the CPDP (КЗЛД) within 72 hours.

## Before public launch

- Lawyer review of `packages/shared/src/policies.ts`, and fill in the data controller details.
- Retention periods stated in the privacy policy (24 / 12 months) are **not enforced by code yet**: schedule a cleanup job.
- Account deletion and data export are handled manually on request.
- Android release signing key (see `.claude/skills/android-apk-ci`).
