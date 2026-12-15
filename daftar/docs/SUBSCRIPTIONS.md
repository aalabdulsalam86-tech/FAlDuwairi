# Subscriptions (System A: Daftar billing)

System A is how a business owner pays Daftar. It is completely separate from System B (the merchant's own records
of what their customers paid, see FINANCIAL_RULES.md). They share no tables and no code paths.

## Plans

Prices are in KWD (3 decimals); yearly = 10 × monthly (two months free). Source of truth: `app.plans`
(migrations `20261215000002`, `20261216000900`, `20261216001000`). `src/components/marketing/plan-catalog.ts` holds a
static copy for the pricing page when the database is unreachable; a unit test keeps it equal to the migrations.

| | Free | Starter | Business | Pro |
|---|---|---|---|---|
| Monthly | 0 | 4.990 | 9.990 | 19.990 |
| Yearly | 0 | 49.900 | 99.900 | 199.900 |
| Orders per month | 20 | 200 | unlimited (fair use) | unlimited (fair use) |
| Products | 25 | 150 | unlimited | unlimited |
| Team members (incl. owner) | 1 | 1 | 3 | 10 |
| Businesses per owner | 1 | 1 | 1 | 3 |
| Dashboard, customers, invoices, WhatsApp templates, data export | ✓ | ✓ | ✓ | ✓ |
| Expenses, profit, payments ledger, calendar, reports, logo on invoices | | ✓ | ✓ | ✓ |
| Inventory, advanced reports, customer segments, invoice designs, recurring expenses, CSV import, team roles, priority support, storefront | | | ✓ | ✓ |
| Several businesses on one account | | | | ✓ |

Recording deposits and payments on an order is part of order taking and works on every plan; the Starter
"payments" feature is the payments ledger page and its export.

## Trial

Every new owner gets a 14-day Business trial at onboarding (`TRIAL_DAYS`, `TRIAL_PLAN` in `src/lib/entitlements`).
No card is asked for. One trial per owner (`startTrialIfEligible`). When it ends without payment the account moves to
Free limits; nothing is deleted.

## Enforcement (server side)

- `resolveEntitlements()` (pure, unit tested) turns the subscription row into the effective plan, limits and features,
  applying trial end, grace period and expiry by time, so a missed cron run never grants extra access.
- Features: pages show `UpgradePrompt`; services check `assertFeature(ctx, …)` and return `plan_feature`.
- Limits: `app.consume_usage()` increments the monthly usage counter inside the same transaction that creates the
  order (raises `PLAN_LIMIT:orders`); products and team seats are counted in their services. Drafts do not count; a
  draft counts when it is confirmed.
- Demo businesses get Business features with no limits and never touch billing.

## Lifecycle

| From | Event | To |
|---|---|---|
| none | onboarding | trialing (Business, 14 days) |
| trialing / free | checkout paid (verified webhook) | active, period = 1 month or 1 year |
| active | period end, not renewed | past_due, `grace_until = period end + 7 days` (features kept) |
| past_due | paid within grace | active (new period starts at the old period end) |
| past_due | grace ends | expired → Free limits |
| active | owner cancels | stays active, `cancel_at_period_end`, then canceled → Free |
| active | owner downgrades | `scheduled_plan_id`, applied at period end |
| active | owner upgrades | immediate checkout for the new plan |
| trialing | trial ends | expired → Free limits |

Renewal is **manual** in this release: the owner pays each period through a new checkout (the subscription page and a
notification remind them). Automatic recurring charges need a provider tokenization flow and are planned with the
MyFatoorah integration.

The billing cron (`/api/cron/billing`, hourly) applies the time-based transitions idempotently (`for update skip
locked`), expires abandoned checkouts and records each run in `app.cron_runs`.

## Checkout and webhooks

1. `startCheckout()` creates an `app.billing_checkouts` row (amount computed on the server, optional coupon) and asks the
   provider for a hosted payment page. The browser is redirected there. Daftar never sees card data.
2. The provider calls `POST /api/webhooks/billing/<provider>`. The route verifies the signature, stores the event in
   `app.webhook_events` (unique per provider and event id), and applies it in the same transaction: payment record
   (`billing_transactions`), numbered subscription invoice, subscription change, coupon redemption, audit log.
3. The return page (`/app/subscription/return`) only reads the checkout state from the database. A redirect with
   `?status=paid` changes nothing.

Duplicate deliveries return 200 and change nothing; concurrent duplicates are serialized by the unique key; forged,
tampered or stale (> 5 minutes) signatures get 401 and are not stored; amount or currency mismatches are rejected.

## Providers

| Provider | Status | Notes |
|---|---|---|
| `sandbox` | **Sandbox: works end to end** | Simulated hosted page ("Test mode — no real money") that sends a webhook signed with `BILLING_WEBHOOK_SECRET` (`x-daftar-signature: t=<unix>,v1=<hex HMAC-SHA256 of "t.body">`). Refused on production builds unless `BILLING_SANDBOX_ALLOWED=true` (staging only). |
| `myfatoorah` | **Needs credentials and verification** | Adapter scaffold (`src/server/billing/myfatoorah.ts`) with `INTEGRATION_VERIFIED = false`; it refuses to run. The TODO list in the file covers: InitiateSession/ExecutePayment flow, auth header, test vs live base URL, webhook signature header and field order, event mapping, refunds, KNET specifics. Verify each against MyFatoorah's current documentation and its test environment before enabling. |
| `tap` | **Needs credentials and verification** | Same status as MyFatoorah (`src/server/billing/tap.ts`). |

No live charge has ever been made by this code. Do not set `BILLING_PROVIDER` to a real provider until the adapter is
completed and verified in the provider's test mode, and an owner has approved going live.

## Coupons

Created in `/admin/coupons` (percent or fixed amount, plan restriction, max redemptions, expiry). Validated on the
server at checkout and redeemed only by the verified payment webhook.

## Subscription invoices

Numbered per year, immutable, viewable and printable at `/billing/invoices/<id>` by the owner. They state the plan,
period, amounts and provider reference. They are not tax invoices; check whether Kuwait or a GCC country requires
VAT/e-invoicing before charging customers there.
