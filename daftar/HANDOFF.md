# Daftar (دفتر): handoff report

Written 2026-12-16 at a pause. Upload this file at the start of a new session to continue from here.

## 1. Where things are

- **Repository:** `aalabdulsalam86-tech/FAlDuwairi`. The app is in `daftar/`, a Next.js SaaS app separate from the
  madrisati static site in the repository root.
- **Branch:** `claude/wonderful-mendel-vzitaf`.
  - Last commit: `05c392d` ("Integration checks, email and Sentry setup, legal review pack").
  - Everything is pushed.
  - GitHub Actions passed all three jobs (unit, database, end-to-end) on the last four commits (14ba91d, ddffc27,
    a719076, 05c392d).
  - No pull request has been opened.
- **Rules for working in the code:** `daftar/CLAUDE.md`. In short:
  - every request goes through `tenantTx` with `business_id` filters and `can()` permission checks;
  - money is integer minor units;
  - every string lives in `messages/{ar,en}`, with the same keys in both;
  - logical CSS only;
  - new migrations go in new files.

  The root CLAUDE.md design rules (Tajawal, navy and gold) do not apply to `daftar/`.
- **Spec:** the original "PROJECT: DAFTAR | دفتر" brief (sections 1–40). Its constraints still apply. In particular:
  - no fake payment success;
  - no compliance claims;
  - no purchases, publishing or live charges without authorisation;
  - report skipped tests honestly;
  - fictional demo data only.

### Stack and versions

- Next.js 16.5.2 (`src/proxy.ts` replaces middleware; async request APIs), React 19.3.1, TypeScript 6, Tailwind 4.3.
- next-intl 4.17 (Arabic is the default, RTL), Zod 4.
- postgres.js connects directly to Postgres; tables live in schema `app`, under row-level security.
- Supabase (Postgres 17, Auth, Storage).
- Tests: Vitest (unit and database projects) and Playwright 1.63 with axe accessibility checks.

### Running it locally

```bash
cd daftar
SUPABASE_INTERNAL_IMAGE_REGISTRY=mirror.gcr.io npm run db:start
npx supabase migration up --include-all
npm run demo:generate -- --email demo@daftar.local   # demo sign-in: demo@daftar.local / Demo-pass-2026 (local only)
npm run dev
npm run typecheck && npm run lint && npm test && npm run test:db && npm run test:e2e
```

- The local database is `postgresql://postgres:postgres@127.0.0.1:54322/postgres`, in Docker container
  `supabase_db_daftar`.
- Chromium is at `/opt/pw-browsers/chromium`.
- If Docker is down in a new sandbox, start `dockerd` first.

## 2. What has been built

**Phase 0 (foundation) and Phase 1 (commercial MVP) are complete.** `CHANGELOG.md` has the full list. The main parts:

- **Sign-in and setup.** Sign-in, 2FA, password reset, 7-step onboarding, and a 14-day Business trial with no card.
- **Orders.** Create, lifecycle, board and calendar views, returns, WhatsApp click-to-chat.
- **Customers.** Phone-first CRM with Kuwaiti addresses, tags, merge, and CSV import and export.
- **Stock and money.**
  - Products and inventory.
  - Payments ledger, expenses with receipts.
  - Invoices and quotations as PDFs with public links, and a storefront.
- **Reporting.** Dashboard and nine reports (CSV, Excel, PDF), notifications.
- **Team.** Roles for owner, manager, sales, preparation, driver and accountant.
- **Account.** Data export, deletion with a 30-day purge.
- **Subscription billing (System A).** It runs only against a sandbox provider:
  - signed webhooks;
  - plans Free 0, Starter 4.990, Business 9.990 and Pro 19.990 KD;
  - coupons, cancel and resume, a 7-day grace period;
  - no automatic renewal.
- **Platform admin console.** Behind platform-admin rights and 2FA; also a help centre and announcements.
- **Marketing site.** Landing, features, pricing, FAQ and contact pages, plus privacy and terms marked as drafts.
- **Demo business.** "Rose Desserts", using the `+965 3000 xxxx` phone range.
- **Tests:**
  - 333 unit tests and 28 database tests;
  - Playwright end-to-end tests for all 22 journeys in the spec, on mobile and desktop (37 passed and 21 skipped
    locally; `docs/TESTING.md` explains the skips).

**Phase 2 (go-live hardening).** The user asked for items 2–7 and said to leave item 1 for now.

| # | Item | Status |
|---|---|---|
| 1 | MyFatoorah integration, including KNET | **Not started, deferred by the user.** Billing still uses the sandbox provider. |
| 2 | Email domain and a live Sentry project | **Steps and checks are ready; the accounts are needed.** `docs/DEPLOYMENT.md` §5 covers it. `npm run check:integrations -- sentry`, `email-dns <domain>` and `email-send <to>` do the checks. The Sentry check was tested only against a mock server. The DNS check is untested, because this sandbox has no DNS. |
| 3 | Legal pages review | **Drafts corrected against the code.** `docs/LEGAL_REVIEW.md` is the lawyer's pack: the blanks, how the app handles data, and 7 questions. It waits for a lawyer. |
| 4 | Mobile Lighthouse above 90 | **Improved, not fully met.** Fonts went from 244 to 150 KB, and toasts load later. Simulated scores: home 79→84, login 86→90, pricing 86→89. With real slow-4G throttling every page scores 91–96. LCP is 1.8–2.0 s and CLS is 0. The rest of the gap is React hydration of about 1,200 elements on the home page, which needs a design change. |
| 5 | Lighthouse on the production domain | **Blocked: there is no deployment.** Run `scripts/lighthouse.sh https://<domain>`. |
| 6 | Security review | **Done internally,** in `docs/SECURITY_REVIEW.md` (SR-01 to SR-13). Fixed: SR-01, SR-02, SR-07, SR-08, SR-11 and SR-13 (see that file for the exact list). Open: see section 4. An external penetration test is still recommended. |
| 7 | Restore drill and a supervised first live payment | **The restore drill passed locally:** `scripts/restore-data.sh`, and `scripts/db-fingerprint.sql` gave an identical fingerprint. Storage files were not included. **The live payment is blocked by item 1.** |

## 3. Decisions waiting for the owner

1. **Backup retention in the privacy policy.** The recommended plan keeps 4 weekly and 3 monthly copies, so data can
   survive about 3 months after deletion. Either the policy states that, or the plan changes.
2. **Contact form messages.** They are never deleted automatically. Choose a period, and a deletion job will be added.
3. **SR-04: the demo business has no plan limits.** Keep it that way or change it.
4. **Final prices, and whether VAT or e-invoicing applies.** Invoices are not presented as tax invoices.
5. **Hosting region.** Frankfurt is planned (Vercel `fra1`, Supabase `eu-central-1`), which means data is stored
   outside Kuwait. The lawyer's question 2 covers this.
6. **Home page redesign,** if a simulated Lighthouse score above 90 is required: fewer icons and elements above the
   fold.

## 4. Open technical items (next code work)

- **SR-03:** the rate-limit IP comes from `X-Forwarded-For`, which is trusted. That is safe only on Vercel, so document
  it or harden it.
- **SR-05:** drivers can update any order column at the database level; the service layer limits them. Add
  column-level or trigger protection.
- **SR-06:** an expense receipt can be shared between expenses, and the MIME type comes from the client. Validate it on
  the server.
- **SR-09 (process):** enrol 2FA on an account before making it a platform admin.
- **SR-10:** issued access tokens stay valid for up to an hour after "sign out everywhere"; this is a Supabase limit.
- **SR-12:** inline styles are allowed by the content security policy; accepted as a trade-off.
- **Item 1, MyFatoorah adapter:**
  - KNET and cards, through the test environment;
  - webhook signature verification, refunds, and idempotency;
  - then a supervised first live payment;
  - never trust success reported by the client.
- **A production restore drill that includes Storage files.**

## 5. Owner actions outside the code

`docs/PRODUCTION_READINESS.md` has the full checklist.

- Commercial licence, and a MyFatoorah (or Tap) merchant account in the company's name.
- Domain and support inbox.
  - Resend: verify the sending domain and add the DNS records (DEPLOYMENT.md §5).
  - Supabase: set up custom SMTP through Resend (smtp.resend.com, port 465, username `resend`, password = the API key).
- Sentry project (EU region), with the DSN set in Vercel.
- Supabase Pro and Vercel Pro accounts, with 2FA on every account.
- Lawyer review using `docs/LEGAL_REVIEW.md`.
- After deploying:
  - Lighthouse on the production domain;
  - the smoke test in PRODUCTION_READINESS;
  - a restore drill on production-like data;
  - an uptime check on `/api/health`.

## 6. Key files

| Topic | Files |
|---|---|
| Rules for working in the code | `daftar/CLAUDE.md` |
| Deployment, email and Sentry setup | `docs/DEPLOYMENT.md` |
| Go-live checklist | `docs/PRODUCTION_READINESS.md` |
| Security findings | `docs/SECURITY_REVIEW.md`, `docs/SECURITY.md` |
| Lawyer's pack | `docs/LEGAL_REVIEW.md`; text in `messages/{ar,en}/landing.json` (`legal.*`) |
| Backups and restore | `docs/BACKUP_RESTORE.md`, `scripts/restore-data.sh`, `scripts/db-fingerprint.sql` |
| Tests and Lighthouse results | `docs/TESTING.md`, `scripts/lighthouse.sh` |
| Billing | `docs/SUBSCRIPTIONS.md`, `src/server/billing/*`, `src/server/services/billing.ts` |
| Money rules | `docs/FINANCIAL_RULES.md`, `src/lib/finance` |
| Integration checks | `scripts/check-integrations.ts` (`npm run check:integrations`) |
| Latest migrations | `supabase/migrations/20261216001100_lock_privileged_columns.sql`, `20261216001200_seed_defaults_definer_only.sql` |

## 7. Suggested first steps when resuming

1. Check out `claude/wonderful-mendel-vzitaf` and confirm GitHub Actions is still green.
2. Read the owner's results from the review period: the lawyer's comments, the account setup, the decisions in
   section 3.
3. Apply the legal text changes in both languages, then run the i18n unit test (the keys must match).
4. If the accounts exist, run `npm run check:integrations` (sentry, email-dns, email-send) and record the results in
   `docs/PRODUCTION_READINESS.md`.
5. Fix SR-05 and SR-06, then start item 1 (MyFatoorah) when the owner gives the go-ahead.
