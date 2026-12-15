# Architecture

A modular monolith: one Next.js 16 application (App Router, React Server Components, server actions) backed by
Supabase (Postgres, Auth, Storage). It runs on Vercel or any Node 22 host / Docker container.

```
Browser (RTL/LTR UI, PWA)
   │  HTML (RSC), server actions, route handlers
   ▼
Next.js server  ─ src/proxy.ts: CSP nonce, security headers, Supabase session refresh, auth redirects
   ├─ src/app/**            pages and server actions per module (orders, customers, …)
   ├─ src/server/services   business logic per module (permission checks + SQL)
   ├─ src/server/context    who is the user, which business, which role/permissions/plan
   ├─ src/server/db         postgres.js: withUser() = RLS as app_user, withSystem() = trusted jobs
   ├─ src/server/billing    subscription provider adapters (sandbox; MyFatoorah/Tap scaffolds)
   ├─ src/server/pdf        HTML → PDF with headless Chromium
   └─ src/lib/*             pure, tested logic: money, finance, entitlements, periods, phone, Kuwait areas, WhatsApp
   │
   ▼
Supabase: Postgres (schema app, RLS) · Auth (email/password, OAuth, TOTP) · Storage (private bucket, signed URLs)
External (optional): Resend (email) · MyFatoorah/Tap (billing) · Sentry-compatible error reporting
```

## Request flow

1. `src/proxy.ts` refreshes the Supabase session cookie, adds a per-request CSP nonce, and redirects signed-out users
   away from `/app`, `/admin` and `/onboarding`.
2. A page calls `requireBusiness(permission?)`: verifies the JWT (`getClaims`), loads the profile, picks the active
   business (cookie → last used → first real business), loads role permissions and the owner's plan entitlements.
3. Services receive this `BusinessContext`, check permissions (`can(ctx, …)`), and run SQL in `tenantTx(ctx, …)`
   (role `app_user` + `app.user_id`, so RLS also applies).
4. Server actions wrap services in `runAction()` and return `{ ok, data }` or a translatable error code; the client
   shows `errors.<code>` from the message files. Raw database errors never reach the browser.

## Modules

| Module | Routes | Service |
|---|---|---|
| Orders | /app/orders, /new, /[id], /[id]/edit | services/orders.ts, payments.ts, messages.ts |
| Customers (CRM) | /app/customers | services/customers.ts |
| Products, inventory | /app/products, /app/inventory | services/products.ts, inventory.ts |
| Payments, expenses | /app/payments, /app/expenses | services/payments.ts, expenses.ts |
| Invoices, quotations | /app/invoices, /app/quotations, public /invoice, /quote, /order | services/invoices.ts, quotations.ts |
| Calendar, deliveries | /app/calendar, /app/deliveries | services/schedule.ts |
| Dashboard, reports | /app/dashboard, /app/reports | services/metrics.ts, reports.ts |
| Team, settings | /app/team, /app/settings | services/team.ts, settings.ts |
| Subscription (System A) | /app/subscription, /api/webhooks/billing | services/billing.ts, server/billing/* |
| Admin | /admin/* | services/admin.ts |
| Public site | /, /features, /pricing, … | static/server components |

## Key decisions

- **Postgres access from the server only.** The Data API is not used for app tables, which removes a whole class of
  client-side query and policy mistakes; RLS still guards every query as defence in depth.
- **Integer money and pure finance functions** shared by UI previews, services, reports and tests.
- **Derived order fields are stored** (paid, outstanding, payment status, profit) and recomputed in the same
  transaction as any change, so lists and reports are fast and consistent.
- **Append-only ledgers** for payments, status history and audit logs.
- **Two separate payment systems:** System A (Daftar subscription billing via provider webhooks) and System B (the
  merchant's manual records of what their customers paid). They share no tables.
- **i18n without locale routes:** the locale is a cookie (`NEXT_LOCALE`, default `ar`); `<html lang dir>` follow it.
- **Offline:** the service worker caches static assets and an offline page only; the order form keeps an unsaved
  draft in localStorage and reuses its request id, so retries after reconnecting cannot create duplicates.

## Scaling notes

Designed for ~10k businesses / 100k customers / 1M orders on a single Supabase Postgres: tenant-leading indexes,
server-side pagination everywhere, aggregate SQL for dashboards, no N+1 queries in list pages, connection pooling
through Supavisor (transaction mode, `prepare: false`). Beyond that: read replicas for reports, partitioning
`orders`/`payments` by business hash, and moving exports and notifications to a job queue (`background_jobs`
table exists for this).
