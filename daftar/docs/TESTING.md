# Testing

Daftar has three automated test layers. All of them run locally without paid services or real credentials.

| Layer | Tool | Where | Needs |
|---|---|---|---|
| Unit | Vitest (project `unit`) | `tests/unit/*.test.ts` | Node only |
| Database and integration | Vitest (project `db`) | `tests/db/*.test.ts` | Local Supabase stack |
| End-to-end | Playwright | `tests/e2e/*.spec.ts` | Local Supabase stack and a production build |

## Commands

Run these from `daftar/`. Start the local stack first for the database and end-to-end layers. [LOCAL_SETUP.md](LOCAL_SETUP.md) has the details.

```bash
npm run lint
npm run typecheck
npm test                 # unit
npm run test:db          # database, RLS, services against real Postgres
npm run build            # the e2e tests run against `next start`
npm run test:e2e         # Playwright, both projects (mobile and desktop)

# one spec or one journey
npx playwright test tests/e2e/money.spec.ts --trace off
npx playwright test -g "J16" --trace off --project desktop
```

- **Database safety.** Both the database and end-to-end layers refuse to run against a non-local database. This covers `tests/db/global-setup.ts` and `tests/e2e/global-setup.ts`. A disposable remote database needs `ALLOW_REMOTE_E2E=true`.
- **Clean-up.** End-to-end users are created with `@e2e.daftar.local` addresses and deleted after each spec. The global setup also removes any left behind by an aborted run.
- **Environment.** Playwright loads `.env.local` (from `npm run env:local`). It starts `next start` on `E2E_PORT` (default 3100).
- **Existing server.** To reuse a running server, set `PW_REUSE_SERVER=1`, or point the tests at one with `E2E_BASE_URL`.
- **Billing sandbox.** The test server starts with `BILLING_SANDBOX_ALLOWED=true`, so the sandbox billing provider works in the production build. That flag is for tests only. See [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md).

## What each layer covers

| Specification area | Covered by |
|---|---|
| Finance rules, integer money | `unit/finance.test.ts`, `unit/money.test.ts`, `db/orders.test.ts` (acceptance figures stored exactly) |
| Database constraints | `db/constraints.test.ts`: append-only payments, audit logs and status history; order amount identities; E.164 phones; refund reasons |
| Tenant isolation (RLS) | `db/tenancy.test.ts`: direct SQL under RLS, cross-business writes, service checks, staff roles, suspended businesses |
| Orders, payments, stock | `db/orders.test.ts`: gap-free numbering under concurrency, idempotent submissions, voids, stock restoration, refund caps, locked orders |
| Entitlements and plan limits | `unit/entitlements.test.ts`, `unit/demo-plan.test.ts`, `unit/landing.test.ts` (advertised features match the migrations), `db/orders.test.ts` (Free plan monthly limit) |
| Billing | `unit/billing.test.ts` (webhook signatures and the 5-minute window, sandbox deliveries, MyFatoorah and Tap refusing payments until verified, prices) and e2e J17 and J22 |
| Auth | `unit/auth.test.ts`, `unit/onboarding.test.ts`, e2e J1, J2 and the sign-in tests |
| Arabic and English | `unit/i18n.test.ts`: identical keys and ICU placeholders in both languages. `unit/client-messages.test.ts`: each area's components only use namespaces that area sends to the browser. E2e J20 checks the language switch and direction |
| RTL and responsive | E2e J20 (`dir` and `lang` on `<html>`) and J21 (bottom navigation on Pixel 7, sidebar on desktop) |
| Accessibility | `e2e/a11y.spec.ts`: axe-core (WCAG 2.0, 2.1 and 2.2 A/AA rules) on the landing page, sign-in, dashboard and new order form, on both projects |
| Reports and exports | `unit/reports.test.ts`, `unit/xlsx.test.ts`, e2e J13 and J19 |
| Retention | `db/retention.test.ts`: purge of businesses deleted more than 30 days ago, idempotent, run recorded |
| Demo data | `db/demo.test.ts`: the demo is separate, consistent with its records, and resettable |
| Monitoring | `unit/monitoring.test.ts`: DSN parsing and scrubbing of personal data before sending |

## The 22 journeys

Every journey from the specification is an automated Playwright test. Journeys that change data run on the desktop project only, because running them twice adds time without adding coverage. Each spec creates its own users and businesses.

| # | Journey | Spec and test |
|---|---|---|
| 1 | Register | `auth.spec.ts` › J1: confirmation email through Mailpit, then the confirmation link |
| 2 | Onboarding | `auth.spec.ts` › J2: all seven steps; the Business trial starts |
| 3 | Create product | `orders.spec.ts` › J3 |
| 4 | Create customer | `orders.spec.ts` › J4 |
| 5 | Create order | `orders.spec.ts` › J5, and `money.spec.ts` › acceptance order |
| 6 | Deposit | `orders.spec.ts` › J6, and `money.spec.ts` › acceptance order |
| 7 | Invoice | `money.spec.ts` › J7: the public link opens without signing in |
| 8 | WhatsApp share | `money.spec.ts` › J8: `wa.me` link and the "link opened" log entry |
| 9 | Complete order | `money.spec.ts` › J9 |
| 10 | Collect remaining | `money.spec.ts` › J10 |
| 11 | Verify profit | `money.spec.ts` › acceptance order: subtotal 30.000, outstanding 20.000, product cost 12.000, gross profit 18.000, other direct costs 3.000, contribution 15.000 |
| 12 | Expense | `money.spec.ts` › J12 |
| 13 | Reports | `money.spec.ts` › J13: profit and loss matches the order and the expense |
| 14 | Refund | `money.spec.ts` › J14: partial refund; the report follows |
| 15 | Inventory restoration | `orders.spec.ts` › J15: stock goes down on confirmation and comes back on cancel and on return |
| 16 | Subscription limit | `orders.spec.ts` › J16: the 21st Free plan order of the month is refused with an upgrade path; drafts do not count |
| 17 | Sandbox upgrade | `billing.spec.ts` › J17: a declined payment changes nothing; a paid one activates Starter |
| 18 | Cross-business access | `security.spec.ts` › J18: seller B gets not-found for seller A's order, customer, invoice and product, and none of A's data appears in the response |
| 19 | Export | `money.spec.ts` › J19: report CSV and customer CSV |
| 20 | Switch ar/en | `i18n-nav.spec.ts` › J20 |
| 21 | Mobile navigation | `i18n-nav.spec.ts` › J21 (mobile project), plus the desktop sidebar check |
| 22 | Duplicate payment webhooks | `billing.spec.ts` › J22: forged, replayed, repeated and concurrent deliveries apply a payment exactly once |

## Results

Only runs that actually happened are listed here.

| Date | Where | Command | Result |
|---|---|---|---|
| 2026-12-15 | Local container | `npm test` | 26 files, 331 tests passed |
| 2026-12-15 | Local container | `npm run test:db` | 5 files, 21 tests passed |
| 2026-12-15 | Local container (four runs, each after a fresh `next build`) | `npx playwright test --trace off` | 37 passed, 21 skipped, 0 failed, 0 flaky on each run (about 1 minute) |
| 2026-12-15 | GitHub Actions (commit 355de53) | Lint, types, unit; database | Passed. The e2e job failed with "No tests found" because the specs were not committed yet |
| 2026-12-15 | GitHub Actions (commit 14ba91d) | All three jobs | Passed: lint and types; unit 26 files, 331 tests; database 5 files, 21 tests; end-to-end 37 passed, 21 skipped (57 s) |

One earlier run failed before any test ran, because Supabase could not bind port 54324 (Mailpit) on the GitHub runner. The same step passed on the runs before and after it.

The 21 skipped tests are intentional:
- On the mobile project, 20 data journeys are skipped because they run on the desktop project only.
- On the desktop project, the mobile-only bottom navigation test is skipped.

The mobile project runs the language switch, mobile navigation, sign-in form and accessibility checks.

## Lighthouse (local production build)

Lighthouse 12.8.2, mobile profile, against `next start` on the test container (not a CDN), with nothing else running.
Each cell is three runs per page. Two throttling methods:

- **Simulated** (the Lighthouse and PageSpeed Insights default) replays everything that loaded before the first
  paint on a slow 4G model. On localhost that is every font and script, so it is pessimistic.
- **DevTools** applies slow 4G and a 4x slower CPU to the real page load.

Latest (2026-12-16, after the changes listed below):

| Page | Performance, simulated (median) | LCP, simulated | Performance, DevTools | LCP, DevTools | TBT, DevTools | CLS | Accessibility | Best practices | SEO |
|---|---|---|---|---|---|---|---|---|---|
| `/` | 83 | 3.7 s | 91–92 | 2.0 s | ~305 ms | 0 | 100 | 100 | 100 |
| `/login` | 90 | 3.3 s | 95 | 1.8 s | ~215 ms | 0 | 100 | 96 | 63 (deliberately `noindex`) |
| `/pricing` | 89 | 3.4 s | 91–93 | 1.9 s | ~305 ms | 0 | 98 | 100 | 100 |

Before the changes (2026-12-15), simulated scores were 79, 86 and 86, with LCP 3.6–4.8 s.

Changes made:
- Each page sends only the message namespaces its area uses. The home page HTML went from 422 KB to 270 KB.
- Fonts went from 244 KB to 150 KB:
  - Inter supplies Latin text in both languages, so IBM Plex Sans Arabic's Latin files are not downloaded.
  - Only Plex's Arabic subset is preloaded.
  - Plex weight 600 was dropped: Arabic semibold text renders at 700.
- The toast library loads after the page is interactive.

Tried without effect:
- Splitting hydration with Suspense boundaries.
- A custom Arabic font subset (only about 10% smaller).

The target is met under DevTools throttling. It is not yet met under simulated throttling on `/` and `/pricing`. What remains is about 250–300 ms of blocking time from hydrating the landing and pricing pages, which have about 1,200 elements, a third of them icon SVG parts. Fewer or CSS-drawn icons would reduce it, but that is a design change.

Re-measure on the production domain with `scripts/lighthouse.sh`. A CDN, HTTP/2 and Brotli change the picture, so production numbers are the ones that count.

## Known gaps

- **Exports.** End-to-end tests check CSV only. Excel output is checked by the unit tests and was opened once with openpyxl. PDF output is not checked automatically, because it needs Chromium at run time and falls back to the print view.
- **Not-found pages.** Pages for another business's records render the not-found page but return HTTP 200, because the app's loading boundary starts streaming before the page decides. No data is sent. J18 asserts the page content, not the status code.
- **Performance.** Lighthouse is not part of CI. See the measurements above, and [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) for the check on the production domain.
- **No visual regression tests.** Layout at 320px is checked by hand and by the mobile project's journeys, not by screenshot comparison.
- **External services.** Live MyFatoorah or Tap payments, Resend email, Sentry delivery and Google or Apple sign-in are not tested. They need real accounts and credentials. Local email goes to Mailpit.
- **Load.** No load or soak tests yet; see [ROADMAP.md](ROADMAP.md).
