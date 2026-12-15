# Local setup

Everything needed for development runs locally with free tools. No paid API is required.

## Requirements

- Node.js 22 (>= 20.18) and npm
- Docker (for the local Supabase stack: Postgres, Auth, Storage, Mailpit)
- Optional: a Chromium/Chrome binary for PDF generation (otherwise `@sparticuz/chromium` is used)

## First run

```bash
cd daftar
npm ci
npm run db:start          # starts local Supabase and applies supabase/migrations/*
npm run env:local         # writes .env.local from .env.example + `supabase status` (random local secrets)
npm run dev               # http://localhost:3000
```

Local services:

| Service | URL |
|---|---|
| App | http://localhost:3000 |
| Supabase API / Auth | http://127.0.0.1:54321 |
| Postgres | postgresql://postgres:postgres@127.0.0.1:54322/postgres |
| Mailpit (all auth and app emails) | http://127.0.0.1:54324 |

Sign up at http://localhost:3000/register, open the confirmation email in Mailpit, then complete onboarding.

## Demo business

- In the app: "Open demo" (dashboard, onboarding, account menu or /demo) creates the fictional business "روز للحلويات / Rose Desserts"
  for the signed-in user (60 customers, 250 orders over 90 days). "Reset demo" rebuilds it. It never touches the
  user's real business. Disable with `DEMO_ENABLED=false`.
- From the command line (local database only):

```bash
npm run demo:generate -- --email demo@daftar.local --password 'Demo-pass-2026' --locale ar
```

## Database workflow

```bash
npx supabase migration new <name>   # create a migration file, then write SQL
npm run db:migrate                  # apply new migrations to the running stack
npm run db:reset                    # rebuild the local database from scratch (deletes local data)
```

## Checks

```bash
npm run lint
npm run typecheck
npm test                 # unit tests (no database)
npm run test:db          # database, RLS and finance tests (needs `npm run db:start` and .env.local)
npm run build && npm run test:e2e   # Playwright journeys (starts `next start` on port 3100)
```

`PDF_CHROMIUM_PATH` points the PDF renderer at a local Chromium (for example `/usr/bin/chromium`). In CI,
`npx playwright install chromium` provides one.

## Email

`EMAIL_PROVIDER=console` (default) prints app emails to the server log. Supabase Auth emails (confirmation, reset)
go to Mailpit locally. To send real email set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and a verified `EMAIL_FROM`.

## Billing sandbox

`BILLING_PROVIDER=sandbox` (default) shows a local checkout page that simulates the provider and calls the webhook
with a valid signature, so the whole upgrade flow can be tested without a payment account. It is refused when
`NODE_ENV=production` unless explicitly allowed for staging.

## Troubleshooting

- `supabase start` pulls images from Docker Hub. If it is rate limited, set
  `SUPABASE_INTERNAL_IMAGE_REGISTRY=mirror.gcr.io` (or log in to Docker Hub) and retry.
- "Invalid environment": run `npm run env:local -- --force` after restarting the stack (keys may change).
- Fonts: IBM Plex Sans Arabic and Inter come from `next/font/google`, which downloads them at build time and serves
  them from the app itself (browsers make no request to Google). The build machine needs access to
  fonts.googleapis.com and fonts.gstatic.com.
