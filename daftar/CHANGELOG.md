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
