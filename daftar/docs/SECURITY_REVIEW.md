# Security review (internal)

**Date:** 2026-12-16
**Reviewed by:** the Daftar development team (code review with tool assistance)
**Version:** working tree of `daftar/` on 2026-12-16, before first deployment

This is an internal review by the people who build Daftar. It is **not** an independent penetration test and
does not replace one. See "Limits" at the end.

## Scope

In priority order:

1. Tenant isolation: services in `src/server/services/*` (`tenantTx`, `business_id` filters, `can()` checks),
   every `withSystem` call site, RLS policies, grants and SECURITY DEFINER functions in `supabase/migrations/*.sql`.
2. Authentication: `src/server/auth.ts`, `src/server/context.ts`, `src/proxy.ts`, `src/app/(auth)/actions.ts`,
   `src/server/services/account.ts`, MFA/aal2 gates (including the admin console), `/auth/confirm`, `/auth/callback`,
   `?next=` handling, sign-out, account deletion.
3. Server actions (`src/app/**/actions.ts`, `src/app/actions/*`): authentication and permission on every action,
   validation, client-supplied ids, mass assignment.
4. Billing (System A): `src/server/billing/*`, `/api/webhooks/billing/[provider]`, sandbox checkout.
5. Public token pages and PDFs: `/invoice`, `/order`, `/quote`, `/s`, `/invite`, `/api/documents/public/*`.
6. Cron routes, `/api/health`, document and export routes, CSV/XLSX output, uploads and storage paths, PDF rendering.
7. Secrets and hardening: `server-only` boundaries, `NEXT_PUBLIC_*` variables, CSP and headers, error messages, logs.
8. Admin console: guards, metadata-only access, audit logging.

Out of scope: `src/app/(marketing)/**` and `src/components/marketing/**` beyond a quick look, the Supabase
platform itself, hosting configuration, dependencies' own code (no dependency audit was run), and the MyFatoorah
and Tap adapters (they are unverified scaffolds that refuse every call).

## Method

- Read the code paths above, file by file. Two small scripts listed every exported server action with its guard
  (`assertBusiness`/`assertUser`/`assertAdmin`) and every exported service function taking a `BusinessContext`
  with its permission check; the gaps were read by hand.
- Proved database findings against the local Supabase stack (`psql` as `app_user` with `app.user_id` set) and
  checked Supabase Auth behaviour (the `amr` claim of a recovery session) against the local GoTrue.
- Added tests for each fix and ran the existing suites: `npm run typecheck`, `npm run lint`, `npm test`,
  `npm run test:db`. `npm run build` and the e2e suite were not run (see Limits).

## Findings

Severity: critical / high / medium / low / info. "Reachable" means reachable by a signed-in user or a visitor
through the app as it is today.

| ID | Severity | Area | Location | Description | Status |
|---|---|---|---|---|---|
| SR-01 | Medium | Tenant isolation / database | `supabase/migrations/20261215000002_security_and_seed.sql:93`, `:145`, `:156`, `:164` | `app_user` had INSERT/UPDATE on every column of `profiles`, `businesses` and `business_members`; the row policies only limit which rows. Proved with `psql`: any signed-in user's role could run `update app.profiles set is_platform_admin = true` on its own row (and `app.is_platform_admin()` then returned true); an owner could set `businesses.owner_id` (pointing the business at another account's paid subscription) or `is_demo` (no plan limits, and "reset demo" would purge it); a team manager could write `extra_permissions`. No service does this today, so it is not reachable without a second bug (SQL injection or a mass-assignment mistake), but it removes the database as a backstop for exactly the escalations that matter most. | **Fixed**: `supabase/migrations/20261216001100_lock_privileged_columns.sql` (column-level grants limited to what services write); `tests/db/privileges.test.ts` |
| SR-02 | Medium | Authentication | `src/server/services/account.ts:225` (`completePasswordReset`), `src/app/(auth)/reset-password/page.tsx` | The reset form's action accepted **any** fully signed-in session, not only one opened from the recovery email. Supabase's `secure_password_change` is off (`supabase/config.jsonc:263`), so someone holding a session (shared or borrowed device, stolen cookie) could set a new password through `/reset-password` without the current password, bypassing the check in `changePassword()`, and the "sign out other sessions" step would then lock the owner out. Reachable. | **Fixed**: the action and page now require a session whose verified `amr` claim shows an email-link sign-in (`otp`/`recovery`/`magiclink`) within the last hour (`isRecentRecoveryAuth` in `src/lib/validation/auth.ts`); unit tests in `tests/unit/auth.test.ts`. Confirmed locally that a recovery `token_hash` session carries `amr: [{method: "otp"}]` and a password sign-in `password`. |
| SR-03 | Low | Rate limiting | `src/server/rate-limit.ts:20` (`clientIp`) | The client IP is the first `X-Forwarded-For` hop. Vercel overwrites that header, but on the documented Docker/other-host deployment behind a proxy that appends to it, a client can send any value and so get a fresh per-IP bucket on every request (sign-in, sign-up, reset, public pages, public PDFs, quote decisions). Per-email and per-user limits still apply to the auth flows. | Open: depends on the host. Before a non-Vercel deployment, take the IP from a header the proxy sets (or the Nth-from-right hop) and document it in DEPLOYMENT.md. |
| SR-04 | Low | Billing / entitlements | `src/lib/entitlements/index.ts:90`, `src/server/services/team.ts:47` | A demo business always gets Business-plan features with unlimited orders and products, and `seatLimit()` returns no limit for demo businesses. A free account can delete the sample data and run a real shop in its demo business, inviting any number of staff, without paying. Revenue impact only; no other tenant is affected. | Open: product decision (for example cap demo seats at 1, block invitations in demo businesses, or expire demo businesses). |
| SR-05 | Low | Database defence in depth | `supabase/migrations/20261215000002_security_and_seed.sql:225` (`orders_update`) | The update policy lets preparation staff and drivers update orders assigned to them (needed for status changes), with `WITH CHECK (is_member)`. At the database level they may change any column of those orders (totals, discount, customer, notes). The service only changes status, so this is not reachable today. | Open: needs a trigger that limits non-`orders.write` updates to the status/delivery columns; larger than a local fix. |
| SR-06 | Low | Uploads | `src/server/services/expenses.ts:152`, `:331` | `verifyReceipt` checks the folder, size and the first bytes. The same receipt path can be attached to two expenses of the same business; changing or deleting the receipt on one removes the file the other still points at. The object's stored content type is whatever the browser sent, within the bucket's MIME allow-list. Same tenant only. | Open: reject a path already used by another expense; set the content type server-side (or re-upload) after sniffing. |
| SR-07 | Low | Input handling | `src/server/services/orders.ts:506` | The order list sort was looked up as `SORTS[f.sort]` on a plain object, so `?sort=constructor` put the text of a native function into `ORDER BY` and the page failed with a server error. The text is fixed (not attacker-controlled), so this was a crash, not SQL injection. | **Fixed**: own-key lookup (`Object.hasOwn`); test in `tests/db/privileges.test.ts`. |
| SR-08 | Low | Secrets in logs | `src/server/email.ts:20` | `EMAIL_PROVIDER` defaults to `console`, and a missing `RESEND_API_KEY` falls back to printing. A production deployment configured that way writes invitation links (with their tokens) and notification emails to the server log. An invitation also requires the invitee's own signed-in email, which limits the impact. | Fixed: outside development the console provider logs only the subject, never the recipient or body. |
| SR-09 | Info | Admin console | `src/app/admin/actions.ts:28` (`assertAdminAal1`) | A platform-admin account that has not yet enrolled TOTP can enrol a factor with only its password (aal1) and then reach aal2. This is inherent to first enrolment. | Open (process): enrol 2FA on an account before setting `is_platform_admin`. |
| SR-10 | Info | Sessions | `src/server/auth.ts` | "Sign out everywhere" and an admin ban do not invalidate access tokens already issued (valid up to 1 hour, `jwt_expiry` 3600). Account deletion is effective immediately (the soft-deleted profile is checked on every request). Documented in SECURITY.md. | Open: Supabase limitation; a shorter `jwt_expiry` reduces the window. |
| SR-11 | Info | SECURITY DEFINER | `supabase/migrations/20261215000002_security_and_seed.sql:284` | `app.seed_business_defaults(p_business)` has no membership check, so `app_user` can call it for any business. It only inserts the default expense categories with `on conflict do nothing`, so an existing business is unchanged. Not reachable from the app. | **Fixed**: execute revoked from `app_user` (`supabase/migrations/20261216001200_seed_defaults_definer_only.sql`); test in `tests/db/privileges.test.ts`. |
| SR-12 | Info | Hardening | `src/proxy.ts:17` | CSP allows `style-src 'unsafe-inline'` (charts and sheets set inline styles). Scripts are nonce-only with `strict-dynamic`, so this does not allow script execution. | Accepted trade-off. |
| SR-13 | Info | Input validation | `src/server/services/messages.ts:39` | `logCommunication` stores `templateKey` without checking it against the known keys or a length limit (the column is unbounded text); any member can write arbitrary text into their own business's communication log. | **Fixed**: template key and action checked against the known lists; test in `tests/db/privileges.test.ts`. |

No critical or high findings were identified within the scope and method above.

## Checked and found sound

- **Tenant isolation in services.** Every service function taking a `BusinessContext` either checks a permission
  (`can`/`assert*`) or reads data whose visibility RLS limits by design (dashboard, notifications, own support
  tickets, assigned-orders views for preparation and driver roles). Queries filter by `ctx.business.id`; updates
  by bare `id` follow a `select … where business_id = … for update` in the same transaction. Composite foreign keys
  stop cross-tenant references. `elevated()` (RLS lifted inside the transaction) is used only for derived fields and
  the customer merge, after the permission and business checks. The existing `tests/db/tenancy.test.ts` passes.
- **`withSystem` call sites.** Public pages resolve the token first and then filter by the resolved business id;
  invitations hash a shape-checked token; billing uses the session user id or a verified webhook reference;
  admin functions are reached only after `assertAdmin()`/`requireAdmin()`; cron routes check the secret first;
  storefront validates the slug pattern; onboarding's slug check reads only slugs.
- **RLS.** All tables in `app` have RLS enabled (checked in `pg_class`). Platform tables are not writable by
  `app_user`; `cron_runs`, `notification_runs` and `contact_messages` are not readable. SECURITY DEFINER functions
  set `search_path = app, pg_temp`; `next_counter`, `consume_usage`, `business_subscription`, `order_stock`,
  `adjust_stock` check membership or permission themselves (exception: SR-11).
- **Business selection.** The `daftar_bid` cookie is used only if it matches an active membership; otherwise the
  context falls back to a business the user belongs to.
- **Authentication.** `getClaims()` verifies the JWT; `aal` comes from the verified claims; whether a factor exists
  is read from `auth.mfa_factors`, not the cookie session. Sessions that still need the second factor are treated as
  signed out by pages, actions and routes. Admin pages and actions require the platform-admin flag and aal2. MFA
  removal requires aal2. Sign-in, sign-up, resend, reset and MFA verification are rate limited per IP and per email or
  user. Sign-up and reset do not reveal whether an address exists. Account deletion re-checks the password (or a
  recent social sign-in), soft-deletes the profile first, then deletes the Auth user.
- **Redirects.** `safeNext()` accepts only same-origin relative paths (rejects `//`, `/\`, control characters,
  absolute URLs and `/auth/*`); recovery links always land on `/reset-password`. Unit tests cover the bypass list.
- **Server actions.** All actions in `src/app/**/actions.ts` authenticate (`assertBusiness`/`assertUser`/
  `assertAdmin`/`getSessionUser`) except the intentionally public ones (sign-in flows, contact form, public quote
  decision), which are rate limited. Inputs go through Zod schemas or explicit checks (`isUuid`, enums); business ids
  never come from the client. Invitations cannot grant `owner` (checked in code and by a table constraint), and
  team changes refuse the owner and the caller's own membership.
- **Billing webhooks.** HMAC-SHA256 over `"<t>.<raw body>"`, constant-time comparison, 300-second tolerance,
  body capped at 64 KB, unique `(provider, event_id)` with retry only for failed events, amount and currency matched
  against the stored checkout, state changes only from verified events (the return page only reads). The sandbox
  provider refuses checkouts and webhooks when `NODE_ENV=production` unless `BILLING_SANDBOX_ALLOWED=true`, and the
  sandbox page and action only act on the signed-in owner's own open checkout. MyFatoorah/Tap refuse every call.
- **Public links.** 32-byte random tokens (HMAC-derived), SHA-256 stored, expiry and revocation enforced in
  `resolve_public_token`; pages expose only the document they were issued for (no staff names, notes or costs),
  send `noindex`/`no-referrer`/`no-store`, and are rate limited per IP. Quote accept/decline works once, only for
  an open, unexpired quotation of an active business. Payment links must be `https://`.
- **Cron and health.** All four cron routes return 503 without `CRON_SECRET` and compare the Bearer token in
  constant time (hash-then-compare). `/api/health` returns only `ok` and a timing.
- **Exports and documents.** Document and report routes re-check the session, permission and plan, and are rate
  limited. All CSV writers prefix cells starting with `= + - @`, tab or CR; cost and profit columns are left out
  for roles without access. XLSX writes values, not formulas.
- **Uploads and storage.** Private bucket with a MIME allow-list and 10 MB limit; object paths are generated on the
  server under the business id; image types are decided by magic bytes; receipt paths must match the business's own
  folder pattern; files are served through short-lived signed URLs after a permission check.
- **PDF rendering.** Chromium with JavaScript disabled and every non-`data:` request aborted; user text in the
  document HTML goes through `escapeHtml`, and the theme name is whitelisted. The same escaped HTML is what the
  in-app preview renders.
- **Secrets.** Server modules import `server-only`; client components import server modules only as types; the only
  `NEXT_PUBLIC_*` values are the Supabase URL and anon key, the app URL and the OAuth on/off flags. Error responses
  carry translatable codes; unexpected errors are logged server-side without tokens or passwords.
- **Headers.** Per-request nonce CSP with `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`,
  `form-action 'self'`; HSTS, `nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy`; `X-Powered-By` off;
  `no-store` on app, admin and public-link pages.
- **Admin console.** Lists show accounts, businesses, plans, billing, support and aggregates only, not merchants'
  customers, orders or payments; every change requires a reason and writes an audit entry with the admin's id;
  admins cannot disable themselves or another admin.

## Changes made in this review

- `supabase/migrations/20261216001100_lock_privileged_columns.sql` (new; applied to the local stack)
- `src/lib/validation/auth.ts`: `isRecentRecoveryAuth`, `RECOVERY_SESSION_MAX_AGE_SECONDS`
- `src/server/services/account.ts`: `isPasswordRecoverySession`; `completePasswordReset` requires it
- `src/app/(auth)/reset-password/page.tsx`: shows the "link expired" card for non-recovery sessions
- `src/server/services/orders.ts`: own-key sort lookup
- Tests: `tests/db/privileges.test.ts` (new), `tests/unit/auth.test.ts` (recovery session cases)

Test results after the changes: `npm run typecheck` and `npm run lint` clean; `npm test` 26 files / 333 tests
passed; `npm run test:db` 6 files / 26 tests passed.

## Limits

- Internal review by the development team, time-boxed to one day, reading code and running local tests. It is not
  an independent penetration test, and it was not run against a deployed environment.
- Not done: dependency/CVE audit, `npm run build` (bundle inspection for leaked server code), the Playwright e2e
  suite, fuzzing, load or denial-of-service testing, review of the Supabase project settings in production (redirect
  allow-list, email templates, SMTP, JWT expiry, `secure_password_change`), and review of hosting and DNS.
- The MyFatoorah and Tap adapters were not reviewed beyond confirming they refuse all calls; they need their own
  review when implemented.
- Findings marked "not reachable" were judged from the code as it is today; future changes to services can make them
  reachable.
- An external penetration test is still recommended before launch, as SECURITY.md says.
