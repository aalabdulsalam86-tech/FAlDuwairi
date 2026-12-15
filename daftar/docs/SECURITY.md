# Security

Daftar stores business and customer data for many independent businesses in one database. The controls below are
layered so that a single mistake (a missing filter, a forged form field) does not expose another tenant's data.

## Tenant isolation

1. **Server-only data access.** Tables live in schema `app`, which is not exposed through the Supabase Data API.
   The browser cannot query tables; it can only call server actions and route handlers.
2. **Context on every request.** `requireBusiness()` / `assertBusiness()` verify the Supabase JWT (`getClaims`),
   confirm the user is an active member of the selected business, and load that member's permissions. The business
   id comes from a cookie, but it is only used after membership is verified; a forged cookie falls back to a
   business the user belongs to.
3. **Service checks.** Every service checks the permission it needs (`can(ctx, "orders.write")`) and filters by
   `business_id = ctx.business.id`.
4. **Row Level Security.** Services run inside `withUser()`: role `app_user` and `app.user_id` set per transaction.
   All 51 tables have RLS enabled; policies use `is_member`, `has_permission` and `can_read_order`. Composite
   foreign keys stop rows from pointing at another tenant's rows.
5. **Tests.** `tests/db/tenancy.test.ts` signs in as business B and tries to read, write and reference business A's
   rows through both raw SQL (RLS) and the services; all attempts must fail.

## Roles and permissions

Roles: owner, manager, sales, preparation, driver, accountant. Permissions are rows in `role_permissions`, plus
optional per-member grants/revocations. Sensitive data is permission-gated, not just hidden in the UI:
product costs and profit (`costs.read`, `reports.profit`), money on orders (`orders.money`), payments and refunds
(`payments.write`, `payments.refund`), team management (`team.manage`), subscription and billing (owner only).
Preparation staff and drivers see only orders assigned to them.

## Authentication

Supabase Auth: email + password (minimum 8 characters with letters and digits), email confirmation, password reset,
optional Google/Apple OAuth (enabled only when configured), and TOTP two-factor authentication. Platform admin pages
require the platform-admin flag **and** an `aal2` session (2FA verified in this session). Sessions are HTTP-only cookies
refreshed by `src/proxy.ts`. Signing out ends the session; "sign out everywhere" revokes all refresh tokens (an access
token already issued to another device stays valid until it expires, at most one hour). A session that has not passed
the second factor, or that belongs to a deleted account, is treated as signed out by every page, action and route.

## Payments

- **System A (Daftar subscriptions):** subscription state changes only after a verified provider webhook
  (HMAC signature, timestamp tolerance, unique `(provider, event_id)` in `webhook_events`). Redirect query strings
  from the payment page are never trusted. No card data is stored or seen by Daftar: hosted provider pages only.
- **System B (merchant records):** payments are typed in by the merchant and labelled as manual records. Daftar does
  not move money for merchants. Payment rows are append-only; corrections are voids with a reason, refunds are
  separate negative entries.

## Secrets

- Server-only variables (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `BILLING_WEBHOOK_SECRET`,
  `RESEND_API_KEY`, provider keys) are read only in `src/server/env.ts`, which imports `server-only`, so importing it
  from a client component fails the build. Only `NEXT_PUBLIC_*` values reach the browser (the Supabase URL and the
  anon key, which grants nothing on the `app` schema).
- `.env.local` is gitignored; `.env.example` holds names and descriptions only.
- Logs never include tokens, passwords or full card/payment payloads; webhook payloads are stored after verification
  for audit, without card data (providers do not send it to us).
- Cron endpoints require `Authorization: Bearer $CRON_SECRET` (constant-time comparison).

## Public links

Invoice, order-tracking and quotation links use 32-byte random tokens; only their SHA-256 hash is stored. Links can
expire and be revoked; resolving a token returns only the one document it was issued for. Public pages send
`Cache-Control: private, no-store` and `noindex`. Storefront pages show only products the owner marked public.

## Web hardening

- CSP with a per-request nonce and `strict-dynamic`; `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`.
- HSTS (2 years, preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, restrictive `Permissions-Policy`. `X-Powered-By` disabled.
- Server actions are POST-only with Next.js origin checks (CSRF protection); route handlers that change state verify
  signatures or secrets.
- Input validated with Zod on the server (the same schemas as the client); SQL uses parameterised tagged templates.
  Dynamic SQL fragments are built only from whitelists (sort keys, columns), never from user text.
- Rate limits (Postgres-backed, `app.rate_limit_hit`) on sign-in, sign-up, password reset and 2FA (per IP and per
  email hash), demo creation, invitations, checkout and coupons, contact and support forms, uploads, public link views,
  PDF generation and exports.
- Uploads: private bucket, size and MIME allow-list, files served through short-lived signed URLs.
- PDF rendering: headless Chromium with JavaScript disabled and every network request blocked except `data:` URLs.

## Audit and privacy

- `audit_logs` (append-only) records sign-in-relevant and money-relevant actions: order status changes, payments,
  voids, refunds, deletions, role changes, subscription changes, exports, admin access.
- Platform admins (flag on the profile plus a 2FA-verified session) see platform metadata only: accounts, businesses,
  plans, billing, support tickets and aggregate counts. The admin console does not show merchants' customers, orders or
  payments. Every admin change requires a reason and is audit-logged with the admin's id. (A time-limited support
  access grant table exists for a future "view as" feature; it is not used yet.)
- Users can export their data (JSON + CSV) and delete their account; business data is soft-deleted, then purged
  after the retention window (see BACKUP_RESTORE.md). Subscription expiry never deletes data.
- Demo businesses are flagged `is_demo`, use unallocated phone numbers, and are excluded from platform metrics.

## Not claimed

Daftar has not had an external penetration test, and no certification (ISO 27001, SOC 2, PCI DSS) is claimed.
Compliance with Kuwaiti data-protection rules (CITRA regulation) must be reviewed by a lawyer before launch.

## Reporting a vulnerability

Email the security contact listed on /contact. Please do not test against other people's businesses.
