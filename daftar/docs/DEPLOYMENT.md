# Deployment

Target: **Vercel** (Next.js app) + **Supabase** (Postgres, Auth, Storage). Both have EU regions; choose the same
region for both (Frankfurt: Vercel `fra1`, Supabase `eu-central-1`, set in `vercel.json`). The app also runs on any
Node 22 host or container (`npm run build && npm start`) with the same environment variables.

Nothing here has been deployed by the development team: no accounts were created, no domain bought, no live charges.

## Accounts you need

| Service | Plan | Why |
|---|---|---|
| GitHub | existing | source and CI |
| Vercel | **Pro** (commercial use is not allowed on Hobby; hourly cron needs Pro) | hosting, cron |
| Supabase | **Pro** (daily backups, no pausing; add PITR when revenue allows) | database, auth, storage |
| Resend (or any SMTP) | Free → Pro as volume grows | auth and notification emails |
| Domain registrar | e.g. a `.com` or `.com.kw` domain | `daftar…` domain, email DNS |
| MyFatoorah or Tap | merchant account (Kuwaiti commercial licence needed) | Daftar subscriptions (after the adapter is verified) |
| Sentry (optional) | Developer/Team | error reporting (`SENTRY_DSN`) |

## 1. Supabase project

1. Create a project in `eu-central-1`. Save the database password in a password manager.
2. Link and push the schema from your machine:
   ```bash
   cd daftar
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push            # applies supabase/migrations/* in order
   ```
3. Storage: the migrations create the private bucket `daftar-private`. Check that it is **not public**.
4. Auth → URL configuration: Site URL `https://<domain>`; redirect URLs `https://<domain>/auth/callback`,
   `https://<domain>/auth/confirm`.
5. Auth → Email templates: paste `supabase/templates/confirmation.html`, `recovery.html`, `email_change.html` and the
   subjects from `supabase/config.jsonc` (they link to `/auth/confirm` with `token_hash`).
6. Auth → SMTP: use Resend's SMTP credentials and a verified sender on your domain (SPF, DKIM, DMARC records).
   Raise the email rate limit from the default.
7. Auth → MFA: TOTP enabled (default). Providers: enable Google/Apple only after creating their OAuth clients, then set
   `NEXT_PUBLIC_AUTH_GOOGLE=true` / `NEXT_PUBLIC_AUTH_APPLE=true`.
8. Database → Connection pooling: use the **transaction pooler** URL (port 6543) for `DATABASE_URL` on Vercel.
   The app uses `prepare: false`, which the pooler requires.
9. The `app` schema must **not** be added to the Data API's exposed schemas.

## 2. Environment variables (Vercel → Settings → Environment Variables)

| Variable | Value |
|---|---|
| `DATABASE_URL` | Supabase transaction pooler URL (server only) |
| `DATABASE_POOL_MAX` | `3`–`5` per function instance |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | project URL and anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | service role / secret key (server only, never `NEXT_PUBLIC_`) |
| `NEXT_PUBLIC_APP_URL` | `https://<domain>` |
| `STORAGE_BUCKET` | `daftar-private` |
| `CRON_SECRET` | 32+ random characters (Vercel Cron sends it as a Bearer token) |
| `PUBLIC_LINK_SECRET` | 64 random hex characters; never change casually (old links stop being re-displayable) |
| `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM`, `SUPPORT_EMAIL` | `resend`, API key, `Daftar <no-reply@<domain>>`, support inbox |
| `BILLING_PROVIDER` | `sandbox` until a real adapter is verified (production then shows "online payment not available yet") |
| `BILLING_WEBHOOK_SECRET` | 32+ random characters |
| `BILLING_SANDBOX_ALLOWED` | `false` in production; `true` only on a staging deployment |
| `MYFATOORAH_API_KEY`, `MYFATOORAH_BASE_URL`, `TAP_SECRET_KEY` | only when the adapters are verified |
| `DEMO_ENABLED` | `true` (demo businesses are isolated and flagged) |
| `PDF_CHROMIUM_PATH` | leave empty on Vercel (uses `@sparticuz/chromium`) |
| `SENTRY_DSN` | optional |
| `NEXT_PUBLIC_AUTH_GOOGLE`, `NEXT_PUBLIC_AUTH_APPLE` | `false` until configured |

Generate secrets with `openssl rand -hex 32`. Use different values for preview and production.

## 3. Vercel project

1. Import the repository; **Root Directory: `daftar`**; framework Next.js; Node 22.
2. Add the variables above for Production (and separate ones for Preview, pointing at a staging Supabase project,
   never at production data).
3. Deploy. `vercel.json` registers the cron jobs (billing hourly, notifications, recurring expenses, retention daily).
4. Function settings: PDF routes need ~1 GB memory and up to 60 s (`maxDuration` is set in the routes).
5. Add the domain, then set `NEXT_PUBLIC_APP_URL` and Supabase Site URL to it.

## 4. After the first deploy

- Sign up with the owner's email, complete onboarding, then make that account a platform admin:
  `update app.profiles set is_platform_admin = true where email = '<owner email>';` (SQL editor), sign in again and
  enrol 2FA (admin pages require it).
- Run the smoke checklist in PRODUCTION_READINESS.md.
- Check `/admin/health`: last cron runs should appear within a day.

## 5. Email domain and error reporting

These need your own accounts. Each step ends with a check that proves it works. Run the checks with the
production variables (for example `vercel env pull .env.production.local`, then replace `.env.local` in the
`check:integrations` npm script with that file for one run; never commit it).

**Email (Resend)**
1. In Resend, add the sending domain (for example `mail.<your-domain>` or the main domain) and create an API key
   with sending access.
2. Add the DNS records Resend shows at your registrar: SPF and MX on the `send` subdomain, DKIM on
   `resend._domainkey`. Also add DMARC: `_dmarc.<domain>` TXT `v=DMARC1; p=none; rua=mailto:<your inbox>`. Raise
   it to `p=quarantine` once reports look clean.
3. Check: `npm run check:integrations -- email-dns <domain>`. It must pass SPF, DKIM, DMARC and, with
   `RESEND_API_KEY` set, show "Resend domain: status verified".
4. In Vercel, set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM="Daftar <no-reply@<domain>>"` and
   `SUPPORT_EMAIL`.
5. In Supabase, go to Project Settings → Auth → SMTP Settings and turn on custom SMTP:

   | Setting | Value |
   |---|---|
   | Host | `smtp.resend.com` |
   | Port | 465 |
   | Username | `resend` |
   | Password | the Resend API key |
   | Sender | the `EMAIL_FROM` address and name |

   Without custom SMTP, Supabase's built-in sender is rate-limited and not meant for production. Upload the
   bilingual templates from `supabase/templates/` (confirmation, recovery, email change) under Auth → Email
   Templates.
6. Check: `npm run check:integrations -- email-send <your own address>`. One email should arrive and not land in
   spam. Then sign up with a second address of yours on the production site, confirm it, and use
   "forgot password". This tests the Supabase emails.

When no provider is configured, emails are not sent. Outside development, only the subject is logged.

**Error reporting (Sentry)**
1. Create a Sentry project (platform: Next.js or Node). Copy its DSN.
2. Set `SENTRY_DSN` in Vercel (production; preview optional) and redeploy.
3. Check: `npm run check:integrations -- sentry`. It must print "accepted (HTTP 200)", and the test error must
   appear in the project's Issues.

Daftar sends server errors itself (`src/instrumentation.ts`, `src/lib/monitoring`), without the Sentry SDK. Emails,
phone-like numbers, ids and tokens are removed before sending. Browser errors are not reported.

## Migrations later

Always: open a pull request with the new migration, let CI run the database tests, take a manual backup
(BACKUP_RESTORE.md), then `npx supabase db push`, then deploy the app. Migrations must be backwards compatible with
the running app version (add columns first, remove later).

## Docker / other hosts

```bash
cd daftar && npm ci && npm run build
NODE_ENV=production PORT=3000 npm start
```
Provide the same variables, a Chromium for PDFs (`PDF_CHROMIUM_PATH`), and call the cron routes from your scheduler
with `Authorization: Bearer $CRON_SECRET`.
