# API and integration points

Daftar does not offer a public REST API in this release. The browser talks to the server through React Server
Components and **server actions** (`src/app/**/actions.ts`); those are internal and may change with any release.
The HTTP route handlers below are the stable integration points.

All responses are JSON unless stated. Errors use translatable codes (`unauthenticated`, `forbidden`, `not_found`,
`validation`, `plan_limit`, `plan_feature`, `rate_limited`, …); raw database errors are never returned.

## Webhooks

### `POST /api/webhooks/billing/{provider}`
Subscription payment events from the billing provider (`sandbox`; `myfatoorah`/`tap` once verified).

- Auth: provider signature. Sandbox: header `x-daftar-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(BILLING_WEBHOOK_SECRET, "<t>.<raw body>")>`, 5-minute tolerance.
- Body (sandbox): `{ "id": "evt_…", "type": "payment.succeeded" | "payment.failed" | "payment.refunded" | "subscription.canceled", "created": <unix>, "data": { "reference": "<checkout reference>", "transactionId": "…", "amountMinor": 9990, "currency": "KWD" } }`
- Responses:
  - `200 {received: true, result: "processed" | "ignored"}` (unknown event types are stored and ignored)
  - `200 {received: true, duplicate: true}` for an event id already processed
  - `200 {received: true, result: "rejected", error}` when the event fails a business check (for example an amount or
    currency that does not match the checkout); stored as failed, nothing applied
  - `401` missing, malformed, stale or wrong signature, or a payload that does not parse (nothing stored)
  - `404` unknown provider, `413` body over 64 KB, `503` provider not configured or not verified
  - `500` unexpected processing error; the event is stored as failed and a redelivery is processed again
- Idempotent per `(provider, event id)`.

## Scheduled jobs

All require `Authorization: Bearer $CRON_SECRET` and answer `503` when `CRON_SECRET` is not configured, `401` when it
does not match. Safe to run more than once. Schedules are in `vercel.json` (UTC).

| Route | Schedule | Does |
|---|---|---|
| `GET/POST /api/cron/billing` | hourly at :17 | trial/grace expiry, cancellations, scheduled downgrades, expired checkouts |
| `GET /api/cron/notifications` | daily 04:00 (07:00 Kuwait) | deliveries due, low stock, unpaid balances, trial ending; email copies per preferences |
| `GET /api/cron/recurring-expenses` | daily 21:10 (00:10 Kuwait) | creates due recurring expenses (catches up at most 12 missed runs) |
| `GET /api/cron/retention` | daily 22:40 | purges businesses deleted more than 30 days ago, with their files |

## Documents (signed-in)

| Route | Permission | Returns |
|---|---|---|
| `GET /api/documents/invoice/{id}` | `invoices.read` | invoice PDF |
| `GET /api/documents/quotation/{id}` | `invoices.read` | quotation PDF |
| `GET /api/reports/{report}?format=csv\|xlsx\|pdf&period=&from=&to=&group=` | per report (`reports.financial` etc.) | report file. Reports: `sales`, `profit_loss`, `expenses`, `payments`, `outstanding`, `products`, `customers`, `inventory`, `channels` |
| `GET /app/customers/export` | `data.export` | customers CSV |
| `GET /app/payments/export` | `payments.read` + plan feature | payments CSV |
| `GET /app/expenses/export` | `expenses.read` + plan feature | expenses CSV |
| `GET /app/expenses/{id}/receipt` | `expenses.read` | redirect to a 120-second signed URL |
| `GET /app/settings/export` | `data.export` (owner, accountant) | ZIP with JSON and CSV of the business (costs left out for roles without cost access) |

PDF routes are rate limited (20 per minute per user). CSV cells that start with `= + - @` are prefixed with `'` so
spreadsheets do not run them as formulas.

## Public pages and files (no sign-in)

| Route | Notes |
|---|---|
| `/invoice/{token}`, `/order/{token}`, `/quote/{token}` | 43-character random token; only its SHA-256 hash is stored; can expire and be revoked; `noindex`, `no-referrer`, `Cache-Control: private, no-store`; rate limited per IP |
| `GET /api/documents/public/invoice/{token}`, `GET /api/documents/public/quote/{token}` | PDF of the shared document (10 per minute per IP) |
| `/s/{storeSlug}` | storefront of a business with the storefront feature; only products marked public |
| `/invite/{token}` | team invitation (7-day expiry, hashed token) |

## Health

`GET /api/health` → `200 {ok: true, dbMs}` when the database answers, `503 {ok: false}` otherwise. No sign-in; reveals
nothing else. Use it for uptime monitoring.

## Auth callbacks

| Route | Use |
|---|---|
| `GET /auth/confirm?token_hash=&type=signup\|recovery\|email_change[&next=]` | links in the Supabase email templates (`supabase/templates/*`); works in any browser |
| `GET /auth/callback?code=` | OAuth (Google/Apple) and PKCE code exchange |

`next` is only followed when it is a same-site relative path.

## Planned

A documented, versioned REST API with per-business API keys (for Zapier-style automations and accounting exports) is
on the roadmap. Until then, integrations should use exports.
