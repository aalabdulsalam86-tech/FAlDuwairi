# Changelog

All notable changes to Daftar. Dates are in Kuwait time.

## [0.1.0] - Unreleased (Phase 0 foundation + Phase 1 commercial MVP)

### Foundation
- Next.js 16 / React 19 / TypeScript strict / Tailwind 4 project with design tokens from the brand palette, IBM Plex
  Sans Arabic + Inter, original logo and icons, light/dark themes, Arabic (default, RTL) and English (LTR).
- Postgres schema in a private `app` schema with Row Level Security on every table, composite tenant keys,
  append-only ledgers, CHECK identities for order money, per-business numbering, plan usage counters.
- Finance library in integer minor units (KWD 3 decimals) with the acceptance case automated.
- Multi-tenant request context, role permissions (owner, manager, sales, preparation, driver, accountant).

### Commercial MVP
- Auth: sign-up with email confirmation, sign-in, password reset, TOTP two-factor sign-in, optional Google/Apple,
  bilingual email templates, rate limits.
- Onboarding: 7 steps, 14-day Business trial without a card.
- Orders: create in one screen with live totals and offline draft, lifecycle with permission-aware transitions,
  numbering (`DF-2026-0001`, prefix configurable), list/board/calendar views (calendar by month and week), filters, duplicate, edit lock,
  delivery failure, cancellation and returns with stock restoration, WhatsApp templates.
- Customers: phone-first CRM, Kuwait addresses, tags, notes, segments, merge, CSV import/export.
- Products and inventory: variants, private images, margin/markup calculator, stock ledger, low-stock alerts.
- Money: payments (deposit, balance, refund, void), payments ledger and outstanding balances, expenses with receipts
  and recurring schedules.
- Documents: invoices and quotations with bilingual PDFs (embedded fonts, QR), public links with hashed tokens,
  quotation acceptance and conversion; storefront page.
- Dashboard with period comparison and deterministic insights; nine reports with CSV, Excel and PDF exports.
- Notifications (in-app and email copies) with preferences; calendar and deliveries for drivers.
- Team invitations and roles; settings; data export; account deletion with 30-day purge.
- Subscriptions (sandbox provider): checkout, signed webhooks, invoices, coupons, cancel/resume/downgrade, grace period.
- Admin console behind platform admin + 2FA; help center and support tickets; announcements.
- Marketing site (landing, features, pricing, about, FAQ, contact, privacy and terms drafts), SEO, PWA.
- Demo business generator ("Rose Desserts") with reset, using an unallocated phone range.
- Sentry-compatible error reporting hook and `/api/health`.
- Tests: 331 unit tests, 21 database tests (constraints, RLS, concurrency, retention), and Playwright end-to-end tests
  for all 22 journeys from the specification plus axe accessibility checks, on mobile and desktop. See docs/TESTING.md.

### Changed during the phase
- Each area of the site sends the browser only the message namespaces it uses (the home page HTML went from 422 KB to
  270 KB); a unit test checks components against these lists.
- When the monthly order limit is reached, the order form shows an upgrade prompt and the order page's message offers
  an upgrade button, instead of an error toast alone.
- Removed `exceljs` (vulnerable dependencies) in favour of a small tested XLSX writer; `npm audit` reports 0 issues.
- Pro plan no longer lists custom permissions and the extended activity log (not built yet).
- Storefront became a Business/Pro plan feature.

### Go-live hardening
- Internal security review (docs/SECURITY_REVIEW.md). Fixed:
  - the app's database role can write only the profile, business and membership columns users may change;
  - a password reset now needs a recent recovery sign-in;
  - email bodies with tokens are no longer printed in production logs;
  - the business seed function is no longer callable by users;
  - communication log entries are validated.
- Restore drill script and data fingerprint (`scripts/restore-data.sh`, `scripts/db-fingerprint.sql`); the documented
  restore procedure was corrected after the drill showed it failed without superuser rights.
- Lighter pages:
  - Arabic font limited to the Arabic subset and three weights, so the fonts are 150 KB instead of 244 KB;
  - toasts load after the page is interactive;
  - `scripts/lighthouse.sh` measures the main pages.
- The pricing page no longer zooms out on phones (a hidden table caption made the page wider than the screen);
  an end-to-end test checks that public pages fit a 360px screen.
- `npm run check:integrations` checks a live Sentry DSN, email DNS records and a real email send.
- Privacy and terms drafts corrected against what the software does; `docs/LEGAL_REVIEW.md` for the lawyer.
