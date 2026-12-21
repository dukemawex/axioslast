# Axiospay (`axioslast`)

Axiospay is a TypeScript fintech monorepo containing a Next.js web application and an Express API. The checked-in code covers authentication, users, wallets and transactions, currency rates, deposits and withdrawals, transfers, bill payments, payment links, paycodes, KYC, PIN and two-factor authentication, OTP, and payment webhooks. Provider integrations include Interswitch and Flutterwave, with configuration for email, Twilio, Dojah, and Smile Identity.

This README describes the implementation, not a certification that the payment system is production-ready or secure for live funds.

## Repository layout

- `apps/api/`: Express and TypeScript backend. Routes live under `src/routes`, business logic under `src/services`, and persistence uses Prisma with PostgreSQL.
- `apps/web/`: Next.js App Router frontend with authentication, dashboard, wallet, swap, deposit, withdraw, bills, payment-link, and other product pages.
- `packages/`: The root npm configuration supports shared packages here, although no `packages` directory is present in the inspected repository root.
- `API_REFERENCE_CARD.md` and `INTERSWITCH_*.md`: Point-in-time integration notes and examples.
- `railway.toml`, `Procfile`, and `start.sh`: Deployment and startup configuration for the API.

## How a request flows

1. The web client calls the API through its Axios/service layer. Authenticated `/api/v1/*` routes use bearer JWT authentication.
2. Express applies CORS, Helmet, compression, logging, body parsing, and route-specific rate limits. Webhook paths can receive a raw body for signature verification.
3. Route handlers validate input and call services. Prisma reads and writes users, wallets, transactions, sessions, payment records, recurring deposits, payment links, and paycodes in PostgreSQL.
4. Provider services communicate with services such as Interswitch or Flutterwave. Webhooks and verification routes update payment state; wallet services apply the corresponding business logic.
5. The Next.js application renders the result and provides dashboard flows for the available product features.

The main API mounts are `/api/v1`, `/api/funding`, and `/api/transfers`. The route aggregator in `apps/api/src/routes/index.ts` is the best starting point for the current authenticated API surface.

## Interswitch OTP and funding flow

The OTP implementation in `apps/api/src/routes/otp.routes.ts` provides authenticated request, verify, and resend endpoints under `/api/v1/otp`:

1. `POST /request` validates an international phone number, transaction reference, and amount, then calls Interswitch. It applies a limit of 3 requests per phone in 10 minutes.
2. `POST /verify` checks the local session, reference, expiry, and attempt count before calling Interswitch. A successful verification returns a transfer token.
3. `POST /resend` invalidates the supplied local session and requests a new OTP.

OTP and verified transfer sessions are stored in a process-local `Map` with a five-minute TTL, not in Redis or PostgreSQL. They therefore are not shared across API instances and are lost on restart. Verification allows at most three attempts; the route deletes sessions after expiry, use, or excessive attempts.

The newer funding router at `/api/funding` provides authenticated `POST /initiate`, `POST /verify`, and `GET /balance/:userId` endpoints. Payment initialization and verification are handled by `payment.service.ts` and stored through Prisma.

**Documentation caution:** `API_REFERENCE_CARD.md` is dated April 17, 2026 and contains historical endpoint examples. Not every route described there is mounted by the current application. For example, `wallet-funding.routes.ts` defines public funding, balance, and Interswitch webhook handlers, but the current `app.ts` and `routes/index.ts` do not import that router. Check the actual mounts and controller authentication before using those examples or exposing payment endpoints.

## Local development

### Prerequisites

- Node.js 22 or 24, as specified by the root `package.json`
- PostgreSQL for Prisma
- Redis when using the Redis-backed features
- Provider credentials only for the integrations you intend to exercise

Install and run the workspaces:

```bash
npm ci
npm run dev --workspace @axiospay/api
npm run dev --workspace @axiospay/web
```

The root also provides:

```bash
npm run type-check
npm run build
npm run lint
```

Set at least `DATABASE_URL` before starting the API. Production startup requires `JWT_SECRET` or the access/refresh secret pair. Configure `FRONTEND_URL` or `CLIENT_URL`, and set the frontend's `NEXT_PUBLIC_API_URL` to the API base URL. Provider-specific variables are documented in `apps/api/src/config/env.ts` and the Interswitch guides.

Many provider values in `env.ts` default to placeholders. Replace them with real configuration only in the appropriate development or secret-management environment. JWT, encryption, and webhook secrets must be explicit, stable, and secret in a deployed environment; randomly generated process-local defaults are not suitable for persistent production security.

### Database commands

```bash
npm run prisma:status --workspace @axiospay/api
npm run prisma:migrate:deploy --workspace @axiospay/api
```

The migration command changes the configured database. Use a disposable development database unless you intentionally intend to migrate another environment. `npm run deploy --workspace @axiospay/api`, the `Procfile`, and `start.sh` can build, migrate, and start the service, so do not run them against production accidentally.

## Verification and deployment status

The inspected root, API, and web package manifests do not define a test script. `COMPLETION_SUMMARY.md` is a historical implementation note whose "production-ready" and security claims have not been independently validated by this README review. Its own testing section lists unit, integration, end-to-end, and load tests as remaining work.

The integration notes say the Railway and Vercel applications may auto-deploy from `main`. Confirm the hosting configuration before merging changes. Live payment testing requires explicit provider sandbox credentials, webhook configuration, and authorization; none is performed by this documentation.

---

## Redis (Upstash + Railway)

### Railway environment variable checklist

- Use `REDIS_URL` from Upstash exactly as provided; Railway stores env vars encrypted at rest by default.
- Ensure there is no leading/trailing whitespace in `REDIS_URL`.
- Use TLS URL format: `rediss://...` (not `redis://...`).
- Set `REDIS_TLS_REJECT_UNAUTHORIZED=false` for Upstash on Railway when strict TLS chain verification fails. This weakens certificate verification and should be revisited when strict verification is possible.
- Prefer `default` user format from Upstash URL (`rediss://default:<password>@...`).
- After updating env vars in Railway, trigger a redeploy only when that deployment is intended.

### Local + Railway test commands

```bash
# Run from repository root
npm run redis:check --workspace @axiospay/api

# Optional full API validation
npm run type-check --workspace @axiospay/api
npm run build --workspace @axiospay/api
```

### Common Upstash/ioredis troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Connection is closed` on startup | URL is `redis://` or missing TLS options | Use `rediss://...` and TLS config (`rejectUnauthorized: false`); note this weakens TLS verification and should be revisited when strict verification is possible |
| `ETIMEDOUT` | Network/connect timeout too low or transient network issue | Keep `connectTimeout` and `commandTimeout`; retry by redeploying only when intended |
| Commands hang then fail late | Offline queue buffering while disconnected | Set `enableOfflineQueue: false` to fail fast |
| Too many retries / noisy reconnects | Unlimited request retries | Set `maxRetriesPerRequest: 3` and bounded `retryStrategy` |
| Works locally but fails on Railway | Misconfigured env var value | Re-copy `REDIS_URL` in Railway, confirm no whitespace, redeploy only when intended |

## Registration email (Railway + Gmail SMTP)

- All transactional emails are sent via SMTP (Gmail recommended).
- Enable 2-step verification on Gmail and generate an App Password.
- Set `SMTP_USER` to your Gmail address and `SMTP_PASS` to the Gmail App Password.
- `EMAIL_FROM` should typically match `SMTP_USER`.

### Railway environment variable checklist (email)

| Variable | Required | Example |
| --- | --- | --- |
| `SMTP_HOST` | optional | `smtp.gmail.com` |
| `SMTP_PORT` | optional | `465` |
| `SMTP_SECURE` | optional | `true` |
| `SMTP_USER` | required | `you@gmail.com` |
| `SMTP_PASS` | required | `xxxx xxxx xxxx xxxx` |
| `EMAIL_FROM` | optional | `you@gmail.com` |
| `FRONTEND_URL` | required | `https://axiospay.vercel.app` |

### Gmail SMTP troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Invalid login` / SMTP auth error | Wrong app password or account password used | Regenerate Gmail App Password and update `SMTP_PASS` |
| `Unable to verify first certificate` | TLS/port mismatch | Use `SMTP_PORT=465` with `SMTP_SECURE=true` |
| Emails not received | Spam filtering or Gmail sender restrictions | Check Spam folder and Gmail security activity |
