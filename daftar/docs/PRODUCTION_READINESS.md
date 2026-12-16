# Production readiness checklist

Status words: **Done** = implemented and covered by automated tests that were run; **Sandbox** = works end to end
against a simulated provider; **Needs credentials** = code path exists but was never run against the real service;
**Planned** = not built; **Owner action** = a decision or account only the business owner can make.

## Product

| Item | Status |
|---|---|
| Orders, customers, products, inventory, payments (manual records), expenses, invoices, quotations, calendar, deliveries, reports + exports, notifications, storefront, team, settings, onboarding, demo | Done |
| Arabic/English, RTL/LTR, mobile layout from 320px, PWA install + offline page | Done |
| Subscription billing (System A) | Sandbox |
| MyFatoorah / Tap for Daftar subscriptions | Needs credentials (adapters refuse to run until verified) |
| Automatic subscription renewal charges | Planned (renewal is a manual checkout each period) |
| Email delivery through Resend | Needs credentials (console provider used in development) |
| Google / Apple sign-in | Needs credentials (buttons hidden until enabled) |
| Error monitoring (Sentry-compatible) | Needs credentials: server errors are sent, scrubbed, to `SENTRY_DSN` through `src/instrumentation.ts`; envelope format unit tested, not yet verified against a live Sentry project |
| Per-member custom permissions, extended activity log for owners | Planned |
| Changing the account email address | Planned (shown read-only) |
| WhatsApp Business API sending, merchant payment collection, courier integrations | Planned (see ROADMAP.md) |

## Before inviting the first paying customer (owner actions)

- [ ] Legal review of `/privacy` and `/terms` by a Kuwaiti lawyer (pages are marked as drafts). Give the lawyer
      `docs/LEGAL_REVIEW.md`: the blanks to fill, how the software handles data, and the open questions.
- [ ] Commercial licence and a MyFatoorah (or Tap) merchant account in the company's name.
- [ ] Complete and verify the MyFatoorah adapter in its test environment (KNET + cards), including webhook signature
      verification and refunds; then a supervised first live payment.
- [ ] Domain, email sending domain (SPF/DKIM/DMARC), support inbox: steps in DEPLOYMENT.md section 5, then
      `npm run check:integrations -- email-dns <domain>` and `email-send <address>`.
- [ ] Sentry project (EU region), DSN in Vercel, then `npm run check:integrations -- sentry`.
- [ ] Decide final prices (the seeded prices are the ones in the brief) and whether VAT/e-invoicing applies.
- [ ] Supabase Pro + Vercel Pro accounts in the company's name; enable 2FA on both, GitHub and the registrar.

## Before launch (technical)

- [ ] Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db`, `npm run build`, `npm run test:e2e` on the
      release commit; CI green on GitHub Actions (the workflow exists but has not run on GitHub yet).
- [ ] Production Supabase: migrations pushed, bucket private, `app` schema not exposed in the Data API, auth URLs and
      email templates set, SMTP configured, email rate limit raised.
- [ ] All secrets generated fresh for production; `BILLING_SANDBOX_ALLOWED=false`; preview deployments use a separate
      Supabase project.
- [ ] Restore drill on production-like data (BACKUP_RESTORE.md); weekly encrypted `pg_dump` scheduled outside
      Supabase. The drill passed locally on 2026-12-16 (`scripts/restore-data.sh`, identical fingerprint); files in
      Storage were not part of it.
- [ ] Platform admin account with 2FA; `/admin/health` shows all four cron jobs running.
- [ ] Lighthouse mobile on `/`, `/pricing`, `/login`, `/app/dashboard` (targets: Performance > 90, LCP < 2.5 s,
      INP < 200 ms, CLS < 0.1); measure on the production domain with `scripts/lighthouse.sh https://<domain>`.
      Local results are in TESTING.md.
- [ ] External penetration test. An internal review was done (SECURITY_REVIEW.md); fix or accept its open findings
      first.
- [ ] Uptime check on `/api/health` (200 when the database is reachable) and alerting on failed cron runs.

## Smoke test after each production deploy (10 minutes)

1. Sign up with a new address, confirm by email, finish onboarding (trial shows 14 days).
2. Create a product, an order with a deposit, issue the invoice, open the public invoice link in a private window.
3. Record the remaining payment, complete the order, check the dashboard and the profit report.
4. Switch to English and back; open the app on a phone.
5. Open the demo, reset it, return to the real business.
6. Check `/admin/health` and the platform logs for errors.

## Estimated monthly infrastructure cost (launch, up to a few hundred businesses)

List prices checked on 16 Dec 2026; confirm on the providers' pricing pages before buying.

| Item | USD / month | Notes |
|---|---|---|
| Vercel Pro (1 member) | 20 | commercial use and hourly cron need Pro; usage beyond included amounts is billed |
| Supabase Pro (1 project, Micro compute) | 25 | includes $10 compute credit, 8 GB database, daily backups (7 days) |
| Resend | 0 → 20 | free up to 3,000 emails/month (100/day); Pro $20 for 50,000 |
| Domain | ~1–3 | yearly fee spread over 12 months (`.com` cheaper than `.com.kw`) |
| Sentry | 0 | free developer tier is enough at launch |
| **Total** | **≈ 46–68** | **≈ KD 14–21** at 0.307 KD/USD |

Later: Supabase PITR add-on (about $100/month for 7 days) once revenue justifies it, a larger compute size above
roughly 1,000 active businesses, and payment provider fees per transaction (MyFatoorah/Tap, per their contract). With
the seeded prices, about 5 paying Starter customers cover the launch infrastructure.
