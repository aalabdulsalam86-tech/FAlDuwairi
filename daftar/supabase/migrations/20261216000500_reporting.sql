-- Reporting, dashboard and notifications support (additive only).

-- New customers per period (dashboard card, customer report).
create index if not exists customers_business_created_idx
  on app.customers (business_id, created_at) where deleted_at is null;

-- Unread notifications for the header badge and the unread-first list.
create index if not exists notifications_unread_idx
  on app.notifications (business_id, user_id) where read_at is null;

-- Email copies of in-app notifications are sent by the cron job outside quiet hours.
-- emailed_at marks a notification as handled for email (sent, or skipped because email is off).
alter table app.notifications add column if not exists emailed_at timestamptz;
create index if not exists notifications_email_pending_idx
  on app.notifications (created_at) where emailed_at is null and user_id is not null;

-- When notifications were last generated for a business on demand (dashboard visit), so the work runs
-- at most once an hour per business. Written only by trusted server code (withSystem); no app_user access.
create table if not exists app.notification_runs (
  business_id uuid primary key references app.businesses (id) on delete cascade,
  generated_at timestamptz not null default now()
);
alter table app.notification_runs enable row level security;
revoke all on app.notification_runs from app_user;
