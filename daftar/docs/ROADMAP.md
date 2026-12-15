# Roadmap

Status labels: **Done** (implemented and tested), **Sandbox** (works end-to-end against a simulated provider),
**Needs credentials** (code path exists, not verified against the real service), **Planned**.

## Phase 0: foundation (done)

Project structure, design tokens and components, i18n (ar/en, RTL/LTR), database schema with RLS, finance library,
authentication, multi-tenant context, CI workflow, demo data generator.

## Phase 1: commercial MVP (this release)

Orders, customers, products, inventory, payments, expenses, invoices, quotations, WhatsApp templates, calendar,
deliveries, dashboard, reports and exports, notifications, storefront, team, settings, onboarding, subscriptions
(sandbox), admin, marketing site, PWA. See CHANGELOG.md for what is done and README.md for status per integration.

## Phase 2: go-live hardening (next)

- Connect MyFatoorah (KNET, cards, Apple Pay) for Daftar subscriptions with a live merchant account; verify
  recurring/renewal behaviour and webhook signatures against the provider's test environment.
- Production email domain (SPF, DKIM, DMARC) through Resend; branded auth emails in Arabic and English.
- Connect a Sentry (or compatible) project to the built-in reporter and verify events arrive; uptime monitoring on /api/health; client-side (browser) error reporting.
- Legal review of privacy policy and terms (Kuwait); VAT/e-invoicing review if GCC rules apply.
- Load test with 1M orders; tune indexes; enable PITR.
- External penetration test.

## Phase 3: growth

- WhatsApp Business Platform (official Cloud API) for automatic confirmations, with opt-in and template approval.
- Merchant payment links through the merchant's own MyFatoorah/Tap account (System B with real collection and
  reconciliation by webhook).
- Courier integrations available in Kuwait; delivery tracking page with live status.
- Customer loyalty (points, coupons on the storefront), abandoned quotation reminders.
- Instagram catalogue sync.

## Phase 4: GCC expansion

- Currencies SAR, AED, BHD, QAR, OMR (the money layer already supports per-currency decimals).
- Country address formats (Saudi national address, UAE makani), phone validation per country.
- Tax features per country (Saudi ZATCA e-invoicing, UAE VAT) after legal verification.
- Multi-branch businesses and per-branch stock.
