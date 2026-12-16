# Daftar (دفتر): notes for Claude

Multi-tenant SaaS for Kuwaiti social-media sellers. Next.js 16 App Router, React 19, strict TypeScript, Tailwind 4,
next-intl (ar default, RTL), Supabase (Postgres + Auth + Storage). This folder is independent of the madrisati site
in the repository root: the root CLAUDE.md design rules (Tajawal, navy/gold) do NOT apply here.

**Resuming work:** read `HANDOFF.md` in this folder first. It holds the current status, open decisions and next steps.

Next.js 16 differs from older versions: `src/proxy.ts` replaces middleware, `cookies()`, `headers()`, `params`
and `searchParams` are async. Read `node_modules/next/dist/docs/` before using an unfamiliar API.

## Commands
- `npm run typecheck`, `npm run lint`, `npm test` (unit), `npm run test:db` (needs the local stack), `npm run test:e2e`
- `npm run db:start` / `db:reset` (Supabase CLI, Docker). Apply new migrations: `npx supabase migration up --include-all`
- `npm run demo:generate -- --email demo@daftar.local` builds the fictional demo business locally

## Data access (most important)
- All tables live in schema `app`, which is NOT exposed through the Supabase Data API. The server talks to Postgres
  directly (`src/server/db.ts`, postgres.js, camelCase result columns, snake_case in SQL and in insert objects).
- Every user request goes through a service in `src/server/services/*` and `tenantTx(ctx, tx => ...)`: it runs
  as role `app_user` with `app.user_id` set, so RLS applies. Always ALSO filter by `business_id = ${ctx.business.id}`
  and check permissions with `can(ctx, "perm")` / `throw new AppError("forbidden")` in the service.
- `withSystem` bypasses RLS: only for cron, webhooks, public token pages (after resolving the token) and admin
  aggregates. Never pass unvalidated client ids into it.
- Server actions live next to their route (`src/app/app/<module>/actions.ts`), start with `"use server"`, and wrap
  the service call in `runAction(async () => { const ctx = await assertBusiness("perm"); ... })`. They return
  `{ ok, data } | { ok: false, error, fieldErrors }`; the client shows `t("errors." + error)`.
- Validate input with Zod schemas in `src/lib/validation/*` (shared by client and server). Field error messages are
  keys of `messages/*/errors.json` (`requiredField`, `invalidAmount`, ...).
- Pages: `const ctx = await requireBusiness("perm")` (redirects when signed out / no access).
- Schema changes: add a new migration file, never edit applied ones. Enable RLS and add policies for new tables.

## Money and finance
- Money is integer minor units everywhere (`*_minor` columns, `number` in TS). KWD has 3 decimals (1 KD = 1000).
  Parse user input with `parseMoney`/`moneyField`, display with `<Money minor currency locale />` or `money()`.
  Never use floats or `Math.round(x * 1000)`.
- All formulas are in `src/lib/finance` (see FINANCIAL_RULES.md). Reuse them; do not re-implement profit maths.
- Unknown costs are `null` (shown as "estimated"), never zero. Stock-type expense categories are cash flow only.
- Order derived fields (paid, outstanding, payment status, profit) are refreshed with `recomputeOrder(tx, id)`.

## UI
- Components: `src/components/ui/*` (Button, Input/Field/NativeSelect, Card, Badge, Dialog/ConfirmDialog, Drawer,
  DropdownMenu, Tabs, Switch, EmptyState, PageHeader, Skeleton) and `src/components/app/*` (Money, MoneyInput,
  status badges, Pagination, SearchBox, FilterSelect, UpgradePrompt). Reuse them; module-specific components go in
  `src/app/.../_components/`.
- RTL first: logical utilities only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`). Icons that point
  a direction get `ltr:rotate-180` / `rtl:` variants.
- No hard-coded user-facing text: every string comes from `messages/{ar,en}/<namespace>.json`, with identical keys
  in both languages (a unit test checks parity and ICU placeholders). Kuwaiti-friendly Arabic, short and clear.
- Mobile first (320px), 44px minimum tap targets, visible focus, labels on every input, `aria-*` on icon buttons.
- Numbers, money, phones and dates use Latin digits with the `num` class; phones `dir="ltr"`.
- Every button must work. Do not show features that are not implemented; hide what the plan or role does not allow.

## Product rules worth remembering
- Demo data is a separate business flagged `is_demo`; demo phone numbers are `+965 3000 xxxx` (unallocated range).
- WhatsApp is click-to-chat only (`wa.me`); we log "link opened", never "delivered".
- Merchant payments (System B) are manual records; Daftar subscription billing (System A) is separate.
- Never trust client-reported payment success; billing state changes only from verified webhooks.
