-- Messages from the public contact form (/contact).
-- Written only by the server through the system connection (src/server/services/contact.ts).
-- RLS is enabled with no policies and app_user has no grants, so signed-in sessions can neither read
-- nor write these rows. Only what is needed to reply is kept (no IP address, no user agent).

create table app.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  email text check (email is null or length(email) <= 254),
  phone text check (phone is null or length(phone) <= 32),
  message text not null check (length(message) between 1 and 4000),
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  status text not null default 'new' check (status in ('new', 'handled', 'spam')),
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint contact_messages_reachable check (email is not null or phone is not null)
);

create index contact_messages_status_created_idx on app.contact_messages (status, created_at desc);

alter table app.contact_messages enable row level security;
revoke all on app.contact_messages from app_user;
revoke all on app.contact_messages from public;
