-- Daftar subscription billing (System A), platform admin and support: additive changes only.
-- Nothing here touches merchant data (System B payments live in app.payments and are unrelated).

-- ---------------------------------------------------------------------------
-- Coupons: a start date, so a coupon has a full date window (valid_from .. valid_until).
-- ---------------------------------------------------------------------------
alter table app.coupons add column valid_from timestamptz;
alter table app.coupons add column updated_at timestamptz not null default now();
create trigger coupons_updated_at before update on app.coupons for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Subscriptions: plan changes that take effect at the end of the paid period (downgrades).
-- Downgrades never delete data; only limits change when the new plan starts.
-- ---------------------------------------------------------------------------
alter table app.subscriptions add column scheduled_plan_id text references app.plans (id);
alter table app.subscriptions add column scheduled_interval text check (scheduled_interval in ('month', 'year'));
create index subscriptions_status_idx on app.subscriptions (status);

-- Human-readable invoice numbers (DFT-2026-000001). Gaps after a rolled-back transaction are expected.
create sequence app.subscription_invoice_number_seq;
create index subscription_invoices_owner_idx on app.subscription_invoices (owner_id, created_at desc);
create index billing_transactions_created_idx on app.billing_transactions (created_at);

-- ---------------------------------------------------------------------------
-- Checkouts: one attempt to pay for a plan period on the provider's hosted page.
-- The amount is fixed here, on the server, from app.plans and the coupon; the webhook must match it.
-- Card data never reaches Daftar.
-- ---------------------------------------------------------------------------
create table app.billing_checkouts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app.profiles (id),
  plan_id text not null references app.plans (id),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  coupon_id uuid references app.coupons (id),
  amount_minor bigint not null check (amount_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0 and discount_minor <= amount_minor),
  total_minor bigint not null check (total_minor >= 0),
  currency char(3) not null default 'KWD',
  provider text not null,
  provider_reference text not null,
  idempotency_key text not null,
  status text not null default 'open' check (status in ('open', 'paid', 'failed', 'expired', 'canceled')),
  failure_reason text,
  expires_at timestamptz not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_reference),
  unique (owner_id, idempotency_key),
  check (total_minor = amount_minor - discount_minor)
);
create index billing_checkouts_owner_idx on app.billing_checkouts (owner_id, created_at desc);
create index billing_checkouts_open_idx on app.billing_checkouts (expires_at) where status = 'open';
create trigger billing_checkouts_updated_at before update on app.billing_checkouts for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Scheduled job runs (shown in the admin system health page).
-- ---------------------------------------------------------------------------
create table app.cron_runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'ok', 'failed')),
  result jsonb,
  error text
);
create index cron_runs_job_idx on app.cron_runs (job, started_at desc);

-- ---------------------------------------------------------------------------
-- Support and audit lookups
-- ---------------------------------------------------------------------------
create index support_tickets_user_idx on app.support_tickets (user_id, created_at desc);
create index support_tickets_status_idx on app.support_tickets (status, updated_at desc);
create index support_messages_ticket_idx on app.support_messages (ticket_id, created_at);
create index audit_logs_action_idx on app.audit_logs (action, created_at desc);
create index webhook_events_status_idx on app.webhook_events (status, received_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security. Writes to these tables happen only in server code running as the owner
-- (checkout creation after the owner check, verified webhooks, cron).
-- ---------------------------------------------------------------------------
alter table app.billing_checkouts enable row level security;
alter table app.cron_runs enable row level security;

grant select on app.billing_checkouts to app_user;
create policy billing_checkouts_owner on app.billing_checkouts for select to app_user
  using (owner_id = app.current_user_id());
-- app.cron_runs: no grant and no policy, so app_user can never see it.
