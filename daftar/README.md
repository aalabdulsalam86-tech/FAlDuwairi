# Daftar | دفتر

**تجارتك مرتبة · Your business, organized.**

Daftar is an Arabic-first, bilingual (Arabic/English, RTL/LTR), mobile-first business manager for home businesses and
social-media sellers in Kuwait: orders, customers, products, stock, payments, expenses, invoices, deliveries, reports
and real profit, in one multi-tenant SaaS.

Stack: Next.js 16 (App Router, server actions), React 19, strict TypeScript, Tailwind CSS 4, Radix/shadcn-style
components, Lucide, React Hook Form + Zod, Recharts, next-intl, date-fns; Supabase (Postgres with Row Level Security,
Auth with TOTP 2FA, Storage); Vitest and Playwright; GitHub Actions. Deploys to Vercel (or any Node 22 host).

## Status

| | |
|---|---|
| **Implemented and tested** | Sign-up/sign-in/reset, TOTP 2FA, 7-step onboarding with 14-day trial, dashboard with period comparison and data-driven insights, orders (lifecycle, numbering, list/board/calendar, filters, duplicate, edit lock), customers (Kuwait addresses, tags, notes, merge, CSV import/export), products (variants, images, margin/markup calculator), inventory ledger, payments (deposits, balances, refunds, voids), expenses (receipts, recurring), invoices and quotations (bilingual PDF, public links, quotation → order), WhatsApp click-to-chat templates, calendar and deliveries, nine reports with CSV/Excel/PDF, notifications, storefront page, team roles and invitations, settings, data export, account deletion with 30-day purge, demo business, admin console (2FA required), help center and support tickets, marketing site, SEO, PWA, error reporting hook, health check |
| **Sandbox** | Daftar subscription billing: checkout, signed webhooks, invoices, coupons, cancel/resume/downgrade, all against a simulated provider (no real money) |
| **Needs credentials** | MyFatoorah/Tap adapters (scaffolds that refuse to run until verified), Resend email, Google/Apple sign-in, Sentry-compatible reporting |
| **Planned** | Automatic renewal charges, WhatsApp Business API, merchant payment collection, courier integrations, per-member custom permissions, extended activity log, public REST API, GCC currencies and tax features (see [docs/ROADMAP.md](docs/ROADMAP.md)) |
| **Known limitations** | See below |

## Quick start (local)

Requirements: Node.js 22, npm, Docker.

```bash
cd daftar
npm ci
npm run db:start      # local Supabase (Postgres, Auth, Storage, Mailpit) + all migrations
npm run env:local     # writes .env.local from the running stack (random local secrets)
npm run dev           # http://localhost:3000   (emails: http://127.0.0.1:54324)
```

Optional demo data (fictional "روز للحلويات / Rose Desserts", 60 customers, 250 orders over 90 days):

```bash
npm run demo:generate -- --email demo@daftar.local --password 'Demo-pass-2026'
```

More in [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run lint` / `typecheck` | ESLint, TypeScript |
| `npm test` | unit tests (no database) |
| `npm run test:db` | database, RLS, finance, retention tests (local stack) |
| `npm run test:e2e` | Playwright journeys on mobile and desktop (after `npm run build`) |
| `npm run db:start` / `db:stop` / `db:reset` / `db:migrate` | local Supabase |
| `npm run env:local` | create `.env.local` for the local stack |
| `npm run demo:generate` | build the demo business for a local user |

## External accounts and configuration

Nothing external is needed for development. For production you need Vercel Pro, Supabase Pro, an email provider
(Resend), a domain, and later a MyFatoorah or Tap merchant account. Every environment variable is listed with its
purpose in [.env.example](.env.example); the step-by-step setup is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), and the
go-live list with a monthly cost estimate (about USD 46–68 / KD 14–21 at launch) is in
[docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md).

## Project layout

```
daftar/
  src/app/              routes: (marketing), (auth), onboarding, app/*, admin/*, public token pages, api/*
  src/server/           server-only code: db, auth, context, services/*, billing/*, documents/*, storage, email, pdf
  src/lib/              pure, tested logic: money, finance, entitlements, validation, phone, Kuwait areas, WhatsApp, xlsx
  src/components/       ui/* primitives, app/* shared app components, shell/*, marketing/*
  messages/{ar,en}/     translations (identical keys, checked by a test)
  supabase/             migrations, email templates, local config
  tests/                unit/, db/, e2e/
  docs/                 product, architecture, database, security, finance, API, testing, deployment, operations
```

## Documentation

[Product requirements](docs/PRODUCT_REQUIREMENTS.md) · [Architecture](docs/ARCHITECTURE.md) ·
[Database](docs/DATABASE.md) · [Security](docs/SECURITY.md) · [API](docs/API.md) ·
[Financial rules](docs/FINANCIAL_RULES.md) · [Subscriptions](docs/SUBSCRIPTIONS.md) ·
[Local setup](docs/LOCAL_SETUP.md) · [Deployment](docs/DEPLOYMENT.md) · [Testing](docs/TESTING.md) ·
[Backup and restore](docs/BACKUP_RESTORE.md) · [Production readiness](docs/PRODUCTION_READINESS.md) ·
[Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md)

## Known limitations

- Subscription renewal is a manual checkout each period; no automatic recurring charge yet.
- Real payment providers are not connected; production shows "online payment not available yet" until one is verified.
- Daftar does not collect money for merchants: payments are records the merchant enters ("manual record").
- WhatsApp is click-to-chat only; Daftar logs "link opened/copied", never "delivered".
- The account email address cannot be changed yet.
- After "sign out of all devices", another device's access token stays valid until it expires (up to 1 hour).
- When customers are merged, voided payments stay attached to the merged-away customer (payments are immutable).
- Receipts uploaded but never attached to a saved expense stay in storage until a cleanup job is added.
- Product performance revenue is before order-level discounts; reports use net figures.
- PDFs need Chromium on the server; if it fails, exports fall back to a print view ("Save as PDF").
- The privacy policy and terms are drafts that need a lawyer's review; no legal or tax compliance is claimed.
- Lighthouse mobile performance is 76–86 (simulated) and 89–96 (DevTools throttling) on a local build, below the target of 90; see docs/TESTING.md. Not measured on a production deployment yet.

## License

Proprietary. Fonts: IBM Plex Sans Arabic and Inter (SIL Open Font License, see `src/server/documents/fonts/`).
