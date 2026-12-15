-- Daftar foundation schema.
-- All application tables live in schema "app", which is NOT exposed through the Supabase Data API.
-- The Next.js server connects with the database owner and runs every user request inside a
-- transaction that does `set local role app_user` and sets `app.user_id`, so Row Level Security
-- applies to every query. Background jobs and webhooks run as the owner (RLS bypassed) and are
-- limited to server-only code paths.

create schema if not exists app;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin;
  end if;
end
$$;

grant app_user to current_user;
grant usage on schema app to app_user;
revoke all on schema app from public;

do $$
begin
  -- Supabase roles: make sure the Data API can never reach the app schema.
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema app from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on schema app from authenticated';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Session helpers
-- ---------------------------------------------------------------------------

create or replace function app.current_user_id() returns uuid
language sql stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function app.tg_set_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Accounts and tenancy
-- ---------------------------------------------------------------------------

create table app.profiles (
  id uuid primary key,                      -- Supabase auth.users.id
  email text not null,
  full_name text,
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  is_platform_admin boolean not null default false,
  last_business_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index profiles_email_key on app.profiles (lower(email)) where deleted_at is null;
create trigger profiles_updated_at before update on app.profiles for each row execute function app.tg_set_updated_at();

create table app.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app.profiles (id),
  name text not null check (length(trim(name)) between 1 and 120),
  slug text not null check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  category text not null default 'other' check (category in
    ('food', 'desserts', 'perfume', 'clothing', 'flowers', 'services', 'handmade', 'ecommerce', 'other')),
  country char(2) not null default 'KW',
  currency char(3) not null default 'KWD',
  timezone text not null default 'Asia/Kuwait',
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  sales_channels text[] not null default '{}',
  phone text,
  instagram text,
  address text,
  logo_path text,
  order_prefix text not null default 'DF' check (order_prefix ~ '^[A-Z0-9]{1,6}$'),
  is_demo boolean not null default false,
  status text not null default 'active' check (status in ('active', 'suspended')),
  suspended_reason text,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index businesses_slug_key on app.businesses (slug);
create index businesses_owner_idx on app.businesses (owner_id) where deleted_at is null;
create trigger businesses_updated_at before update on app.businesses for each row execute function app.tg_set_updated_at();

create table app.business_settings (
  business_id uuid primary key references app.businesses (id) on delete cascade,
  invoice_prefix text not null default 'INV' check (invoice_prefix ~ '^[A-Z0-9]{1,6}$'),
  invoice_language text not null default 'bilingual' check (invoice_language in ('ar', 'en', 'bilingual')),
  invoice_theme text not null default 'classic' check (invoice_theme in ('classic', 'minimal', 'bold')),
  invoice_terms text,
  invoice_footer text,
  invoice_due_days int not null default 0 check (invoice_due_days between 0 and 365),
  payment_instructions text,
  show_invoice_qr boolean not null default true,
  inventory_enabled boolean not null default false,
  stock_deduct_on text not null default 'confirmed' check (stock_deduct_on in ('confirmed', 'completed')),
  max_orders_per_day int check (max_orders_per_day > 0),
  closed_weekdays int[] not null default '{}',
  working_hours jsonb not null default '{}'::jsonb,
  delivery_slots text[] not null default '{}',
  quiet_hours_start time,
  quiet_hours_end time,
  segment_rules jsonb not null default '{"highValueMinor": 100000, "inactiveDays": 60, "frequentOrders": 5}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger business_settings_updated_at before update on app.business_settings for each row execute function app.tg_set_updated_at();

create table app.permissions (
  key text primary key,
  description text not null
);

create table app.roles (
  key text primary key check (key in ('owner', 'manager', 'sales', 'preparation', 'driver', 'accountant')),
  sort int not null
);

create table app.role_permissions (
  role text not null references app.roles (key) on delete cascade,
  permission text not null references app.permissions (key) on delete cascade,
  primary key (role, permission)
);

create table app.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  user_id uuid not null references app.profiles (id),
  role text not null references app.roles (key),
  status text not null default 'active' check (status in ('active', 'removed')),
  extra_permissions text[] not null default '{}',
  revoked_permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id),
  unique (business_id, id)
);
create index business_members_user_idx on app.business_members (user_id) where status = 'active';
create trigger business_members_updated_at before update on app.business_members for each row execute function app.tg_set_updated_at();

create table app.invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  email text not null,
  role text not null references app.roles (key) check (role <> 'owner'),
  token_hash text not null unique,
  invited_by uuid not null references app.profiles (id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references app.profiles (id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invitations_business_idx on app.invitations (business_id);

-- Concurrency-safe document numbering (orders, invoices, quotations, credit notes).
create table app.business_counters (
  business_id uuid not null references app.businesses (id) on delete cascade,
  kind text not null check (kind in ('order', 'invoice', 'quotation', 'credit_note')),
  year int not null,
  last_value int not null default 0,
  primary key (business_id, kind, year)
);

-- Monthly plan usage (e.g. orders created this month), incremented in the same transaction.
create table app.usage_counters (
  business_id uuid not null references app.businesses (id) on delete cascade,
  metric text not null,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  value int not null default 0,
  primary key (business_id, metric, period)
);

-- ---------------------------------------------------------------------------
-- Permission checks used by RLS
-- ---------------------------------------------------------------------------

create or replace function app.is_member(p_business uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp
as $$
  select exists (
    select 1
    from app.business_members m
    join app.businesses b on b.id = m.business_id and b.deleted_at is null
    where m.business_id = p_business
      and m.user_id = app.current_user_id()
      and m.status = 'active'
  )
$$;

-- Write permissions are refused while a business is suspended; read permissions (*.read) still work.
create or replace function app.has_permission(p_business uuid, p_permission text) returns boolean
language sql stable security definer set search_path = app, pg_temp
as $$
  select exists (
    select 1
    from app.business_members m
    join app.businesses b on b.id = m.business_id and b.deleted_at is null
    where m.business_id = p_business
      and m.user_id = app.current_user_id()
      and m.status = 'active'
      and (b.status = 'active' or p_permission like '%.read' or p_permission like '%.read_assigned')
      and (
        p_permission = any (m.extra_permissions)
        or (
          exists (select 1 from app.role_permissions rp where rp.role = m.role and rp.permission = p_permission)
          and not (p_permission = any (m.revoked_permissions))
        )
      )
  )
$$;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = app, pg_temp
as $$
  select coalesce((select is_platform_admin from app.profiles where id = app.current_user_id() and deleted_at is null), false)
$$;

create or replace function app.next_counter(p_business uuid, p_kind text, p_year int) returns int
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
declare
  v int;
begin
  if not app.is_member(p_business) then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  insert into app.business_counters as c (business_id, kind, year, last_value)
  values (p_business, p_kind, p_year, 1)
  on conflict (business_id, kind, year) do update set last_value = c.last_value + 1
  returning last_value into v;
  return v;
end
$$;

-- Adds one to a monthly usage counter; raises PLAN_LIMIT (and so rolls back the caller) above the limit.
create or replace function app.consume_usage(p_business uuid, p_metric text, p_period text, p_limit int) returns int
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
declare
  v int;
begin
  if not app.is_member(p_business) then
    raise exception 'not a member of this business' using errcode = '42501';
  end if;
  insert into app.usage_counters as u (business_id, metric, period, value)
  values (p_business, p_metric, p_period, 1)
  on conflict (business_id, metric, period) do update set value = u.value + 1
  returning value into v;
  if p_limit is not null and v > p_limit then
    raise exception 'PLAN_LIMIT:%', p_metric using errcode = 'P0001';
  end if;
  return v;
end
$$;

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------

create table app.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  phone text check (phone ~ '^\+[1-9]\d{6,14}$'),
  whatsapp text check (whatsapp ~ '^\+[1-9]\d{6,14}$'),
  instagram text,
  email text,
  preferred_language text not null default 'ar' check (preferred_language in ('ar', 'en')),
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  notes text,
  merged_into_id uuid,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (business_id, id)
);
create unique index customers_phone_key on app.customers (business_id, phone)
  where phone is not null and deleted_at is null;
create index customers_business_name_idx on app.customers (business_id, lower(name)) where deleted_at is null;
create trigger customers_updated_at before update on app.customers for each row execute function app.tg_set_updated_at();

create table app.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  customer_id uuid not null,
  label text,
  governorate text check (governorate in ('capital', 'hawalli', 'farwaniya', 'ahmadi', 'jahra', 'mubarak_al_kabeer')),
  area text,
  block text,
  street text,
  avenue text,
  building text,
  floor text,
  apartment text,
  paci_number text check (paci_number is null or paci_number ~ '^\d{6,12}$'),
  landmark text,
  maps_url text check (maps_url is null or maps_url ~ '^https://'),
  instructions text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (business_id, customer_id) references app.customers (business_id, id) on delete cascade
);
create index customer_addresses_customer_idx on app.customer_addresses (customer_id);
create trigger customer_addresses_updated_at before update on app.customer_addresses for each row execute function app.tg_set_updated_at();

create table app.customer_tags (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  unique (business_id, name),
  unique (business_id, id)
);

create table app.customer_tag_assignments (
  business_id uuid not null,
  customer_id uuid not null,
  tag_id uuid not null,
  primary key (customer_id, tag_id),
  foreign key (business_id, customer_id) references app.customers (business_id, id) on delete cascade,
  foreign key (business_id, tag_id) references app.customer_tags (business_id, id) on delete cascade
);

create table app.customer_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  customer_id uuid not null,
  body text not null check (length(body) between 1 and 4000),
  author_id uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (business_id, customer_id) references app.customers (business_id, id) on delete cascade
);
create index customer_notes_customer_idx on app.customer_notes (customer_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------

create table app.product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  sort int not null default 0,
  unique (business_id, name),
  unique (business_id, id)
);

create table app.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  category_id uuid,
  name_ar text not null check (length(trim(name_ar)) between 1 and 120),
  name_en text,
  description text,
  image_path text,
  sku text,
  barcode text,
  type text not null default 'physical' check (type in ('physical', 'digital', 'service', 'custom', 'made_to_order')),
  price_minor bigint not null check (price_minor >= 0),
  cost_minor bigint check (cost_minor >= 0),            -- null = unknown, never zero by default
  packaging_cost_minor bigint check (packaging_cost_minor >= 0),
  prep_minutes int check (prep_minutes >= 0),
  track_inventory boolean not null default false,
  stock_quantity int not null default 0,
  low_stock_threshold int check (low_stock_threshold >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (business_id, id),
  foreign key (business_id, category_id) references app.product_categories (business_id, id) on delete set null (category_id)
);
create unique index products_sku_key on app.products (business_id, sku) where sku is not null and deleted_at is null;
create index products_business_idx on app.products (business_id, is_active) where deleted_at is null;
create trigger products_updated_at before update on app.products for each row execute function app.tg_set_updated_at();

create table app.product_variants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  product_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 80),   -- e.g. "Large / Oud"
  options jsonb not null default '{}'::jsonb,                        -- {"size": "L", "fragrance": "Oud"}
  sku text,
  price_minor bigint check (price_minor >= 0),                       -- null = product price
  cost_minor bigint check (cost_minor >= 0),                         -- null = product cost
  stock_quantity int not null default 0,
  is_active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, product_id) references app.products (business_id, id) on delete cascade
);
create index product_variants_product_idx on app.product_variants (product_id);
create trigger product_variants_updated_at before update on app.product_variants for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

create table app.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  order_number text not null,
  client_request_id uuid,                 -- idempotency key from the client (prevents duplicate submits)
  customer_id uuid,
  customer_name text,                     -- snapshot at order time ("walk-in" when null)
  customer_phone text,
  status text not null default 'pending' check (status in
    ('draft', 'pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed', 'cancelled', 'returned')),
  channel text check (channel in ('instagram', 'whatsapp', 'tiktok', 'snapchat', 'website', 'store', 'storefront', 'other')),
  priority text not null default 'normal' check (priority in ('normal', 'high', 'urgent')),
  order_date date not null,
  prep_date date,
  delivery_date date,
  delivery_slot text,
  fulfillment text not null default 'none' check (fulfillment in ('delivery', 'pickup', 'none')),
  delivery_address jsonb,
  recipient_name text,
  recipient_phone text,
  gift_message text,
  is_anonymous_gift boolean not null default false,
  customer_notes text,
  internal_notes text,
  payment_link text check (payment_link is null or payment_link ~ '^https://'),
  assigned_to uuid references app.profiles (id),
  driver_id uuid references app.profiles (id),
  delivered_at timestamptz,
  delivery_failed_at timestamptz,
  delivery_failure_reason text,
  -- amounts (integer minor units, computed by src/lib/finance and checked here)
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0 and discount_minor <= subtotal_minor),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null,
  customization_cost_minor bigint check (customization_cost_minor >= 0),
  packaging_cost_minor bigint check (packaging_cost_minor >= 0),
  courier_cost_minor bigint check (courier_cost_minor >= 0),
  processing_fee_minor bigint check (processing_fee_minor >= 0),
  cogs_minor bigint not null default 0 check (cogs_minor >= 0),
  cogs_complete boolean not null default false,
  direct_costs_minor bigint not null default 0 check (direct_costs_minor >= 0),
  -- derived from payments (src/lib/finance summarizePayments), refreshed in the same transaction
  paid_minor bigint not null default 0 check (paid_minor >= 0),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  allowance_minor bigint not null default 0 check (allowance_minor >= 0 and allowance_minor <= total_minor),
  outstanding_minor bigint not null default 0,
  payment_status text not null default 'unpaid' check (payment_status in
    ('unpaid', 'partially_paid', 'paid', 'partially_refunded', 'refunded', 'overpaid')),
  net_sales_minor bigint not null default 0,
  gross_profit_minor bigint not null default 0,
  contribution_minor bigint not null default 0,
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  quotation_id uuid,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (business_id, id),
  unique (business_id, order_number),
  check (total_minor = subtotal_minor - discount_minor + delivery_fee_minor + tax_minor),
  check (net_sales_minor = total_minor - tax_minor - allowance_minor),
  check (gross_profit_minor = net_sales_minor - cogs_minor),
  check (contribution_minor = gross_profit_minor - direct_costs_minor),
  check (status <> 'completed' or completed_at is not null),
  foreign key (business_id, customer_id) references app.customers (business_id, id) on delete set null (customer_id)
);
create unique index orders_client_request_key on app.orders (business_id, client_request_id) where client_request_id is not null;
create index orders_business_date_idx on app.orders (business_id, order_date desc) where deleted_at is null;
create index orders_business_status_idx on app.orders (business_id, status) where deleted_at is null;
create index orders_business_delivery_idx on app.orders (business_id, delivery_date) where deleted_at is null and delivery_date is not null;
create index orders_business_completed_idx on app.orders (business_id, completed_at) where status = 'completed' and deleted_at is null;
create index orders_customer_idx on app.orders (customer_id) where customer_id is not null;
create index orders_outstanding_idx on app.orders (business_id) where outstanding_minor <> 0 and deleted_at is null;
create trigger orders_updated_at before update on app.orders for each row execute function app.tg_set_updated_at();

create table app.order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_id uuid not null,
  product_id uuid,
  variant_id uuid,
  name text not null check (length(trim(name)) between 1 and 200),
  options text,
  quantity int not null check (quantity between 1 and 100000),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  unit_cost_minor bigint check (unit_cost_minor >= 0),
  line_subtotal_minor bigint not null,
  stock_deducted boolean not null default false,
  sort int not null default 0,
  check (line_subtotal_minor = quantity * unit_price_minor),
  foreign key (business_id, order_id) references app.orders (business_id, id) on delete cascade,
  foreign key (business_id, product_id) references app.products (business_id, id) on delete set null (product_id),
  foreign key (business_id, variant_id) references app.product_variants (business_id, id) on delete set null (variant_id)
);
create index order_items_order_idx on app.order_items (order_id);
create index order_items_product_idx on app.order_items (business_id, product_id) where product_id is not null;

create table app.order_status_history (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_id uuid not null,
  from_status text,
  to_status text not null,
  changed_by uuid,
  note text,
  created_at timestamptz not null default now(),
  foreign key (business_id, order_id) references app.orders (business_id, id) on delete cascade
);
create index order_status_history_order_idx on app.order_status_history (order_id, created_at);

create or replace function app.tg_order_status_history() returns trigger
language plpgsql security definer set search_path = app, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into app.order_status_history (business_id, order_id, from_status, to_status, changed_by)
    values (new.business_id, new.id, null, new.status, app.current_user_id());
  elsif new.status is distinct from old.status then
    insert into app.order_status_history (business_id, order_id, from_status, to_status, changed_by, note)
    values (new.business_id, new.id, old.status, new.status, app.current_user_id(),
            case when new.status = 'cancelled' then new.cancel_reason end);
  end if;
  return new;
end
$$;
create trigger orders_status_history after insert or update of status on app.orders
  for each row execute function app.tg_order_status_history();

create table app.order_attachments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  order_id uuid not null,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes int not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (business_id, order_id) references app.orders (business_id, id) on delete cascade
);
create index order_attachments_order_idx on app.order_attachments (order_id);

-- ---------------------------------------------------------------------------
-- Money: merchant payments and refunds (one append-only ledger)
-- ---------------------------------------------------------------------------

create table app.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  order_id uuid,
  customer_id uuid,
  kind text not null check (kind in ('payment', 'refund')),
  amount_minor bigint not null check (amount_minor > 0),
  method text not null check (method in
    ('cash', 'knet', 'bank_transfer', 'payment_link', 'credit_card', 'debit_card', 'apple_pay', 'other')),
  status text not null default 'succeeded' check (status in ('succeeded', 'pending', 'failed', 'voided')),
  refund_reason text check (refund_reason in ('return', 'compensation', 'overpayment', 'cancellation', 'other')),
  is_deposit boolean not null default false,
  reference text,
  note text,
  attachment_path text,
  paid_at timestamptz not null default now(),
  provider text,                      -- set by integrated providers; null for manual records
  provider_payment_id text,
  idempotency_key uuid,
  recorded_by uuid references app.profiles (id),
  voided_at timestamptz,
  voided_by uuid references app.profiles (id),
  void_reason text,
  created_at timestamptz not null default now(),
  check ((kind = 'refund') = (refund_reason is not null)),
  check ((status = 'voided') = (voided_at is not null)),
  foreign key (business_id, order_id) references app.orders (business_id, id),
  foreign key (business_id, customer_id) references app.customers (business_id, id) on delete set null (customer_id)
);
create unique index payments_idempotency_key on app.payments (business_id, idempotency_key) where idempotency_key is not null;
create unique index payments_provider_key on app.payments (provider, provider_payment_id) where provider_payment_id is not null;
create index payments_order_idx on app.payments (order_id);
create index payments_business_paid_idx on app.payments (business_id, paid_at desc);

-- Financial records are append-only: amounts never change; corrections are voids or refunds.
create or replace function app.tg_payments_immutable() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('app.allow_purge', true) = 'on' then
      return old;
    end if;
    raise exception 'payments cannot be deleted; void them instead' using errcode = '42501';
  end if;
  if new.amount_minor <> old.amount_minor or new.kind <> old.kind or new.business_id <> old.business_id
     or new.order_id is distinct from old.order_id or new.method <> old.method
     or new.paid_at <> old.paid_at or new.refund_reason is distinct from old.refund_reason then
    raise exception 'payment amounts and details are immutable' using errcode = '42501';
  end if;
  if old.status = 'voided' or old.status = 'failed' then
    raise exception 'a voided or failed payment cannot change' using errcode = '42501';
  end if;
  if old.status = 'succeeded' and new.status not in ('succeeded', 'voided') then
    raise exception 'a succeeded payment can only be voided' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger payments_immutable before update or delete on app.payments
  for each row execute function app.tg_payments_immutable();

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------

create table app.expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  key text,                                -- system categories have a key; custom ones do not
  name_ar text not null,
  name_en text not null,
  -- 'operating' counts against profit; 'stock' (inventory, ingredients, packaging stock) is cash-flow only,
  -- because its cost reaches profit through product costs when goods are sold (no double counting).
  kind text not null default 'operating' check (kind in ('operating', 'stock')),
  is_archived boolean not null default false,
  sort int not null default 0,
  unique (business_id, key),
  unique (business_id, id)
);

create table app.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  category_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  description text not null,
  supplier text,
  payment_method text,
  frequency text not null check (frequency in ('weekly', 'monthly', 'yearly')),
  next_run_on date not null,
  is_active boolean not null default true,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, category_id) references app.expense_categories (business_id, id)
);
create trigger recurring_expenses_updated_at before update on app.recurring_expenses for each row execute function app.tg_set_updated_at();

create table app.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  category_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  spent_on date not null,
  description text,
  supplier text,
  payment_method text check (payment_method in
    ('cash', 'knet', 'bank_transfer', 'payment_link', 'credit_card', 'debit_card', 'apple_pay', 'other')),
  receipt_path text,
  order_id uuid,
  recurring_expense_id uuid,
  recurring_run_on date,
  notes text,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (business_id, category_id) references app.expense_categories (business_id, id),
  foreign key (business_id, order_id) references app.orders (business_id, id) on delete set null (order_id),
  foreign key (business_id, recurring_expense_id) references app.recurring_expenses (business_id, id) on delete set null (recurring_expense_id)
);
create unique index expenses_recurring_run_key on app.expenses (recurring_expense_id, recurring_run_on)
  where recurring_expense_id is not null;
create index expenses_business_date_idx on app.expenses (business_id, spent_on desc) where deleted_at is null;
create trigger expenses_updated_at before update on app.expenses for each row execute function app.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Invoices and quotations
-- ---------------------------------------------------------------------------

create table app.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  order_id uuid not null,
  invoice_number text not null,
  status text not null default 'issued' check (status in ('issued', 'void')),
  issue_date date not null,
  due_date date,
  language text not null check (language in ('ar', 'en', 'bilingual')),
  theme text not null default 'classic',
  -- Snapshot of business, customer, items and totals at issue time. Never edited afterwards.
  snapshot jsonb not null,
  total_minor bigint not null check (total_minor >= 0),
  created_by uuid references app.profiles (id),
  void_reason text,
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, invoice_number),
  foreign key (business_id, order_id) references app.orders (business_id, id)
);
create index invoices_order_idx on app.invoices (order_id);

create or replace function app.tg_invoices_immutable() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('app.allow_purge', true) = 'on' then
      return old;
    end if;
    raise exception 'invoices cannot be deleted; void them instead' using errcode = '42501';
  end if;
  if new.snapshot <> old.snapshot or new.total_minor <> old.total_minor or new.invoice_number <> old.invoice_number
     or new.order_id <> old.order_id or new.issue_date <> old.issue_date then
    raise exception 'issued invoices are immutable' using errcode = '42501';
  end if;
  if old.status = 'void' then
    raise exception 'a void invoice cannot change' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger invoices_immutable before update or delete on app.invoices
  for each row execute function app.tg_invoices_immutable();

create table app.quotations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  quotation_number text not null,
  customer_id uuid,
  customer_name text,
  customer_phone text,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined', 'expired', 'converted')),
  valid_until date,
  notes text,
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0 and discount_minor <= subtotal_minor),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  total_minor bigint not null,
  converted_order_id uuid,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  unique (business_id, quotation_number),
  check (total_minor = subtotal_minor - discount_minor + delivery_fee_minor),
  foreign key (business_id, customer_id) references app.customers (business_id, id) on delete set null (customer_id),
  foreign key (business_id, converted_order_id) references app.orders (business_id, id) on delete set null (converted_order_id)
);
create trigger quotations_updated_at before update on app.quotations for each row execute function app.tg_set_updated_at();

create table app.quotation_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  quotation_id uuid not null,
  product_id uuid,
  name text not null,
  quantity int not null check (quantity between 1 and 100000),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  line_subtotal_minor bigint not null,
  sort int not null default 0,
  check (line_subtotal_minor = quantity * unit_price_minor),
  foreign key (business_id, quotation_id) references app.quotations (business_id, id) on delete cascade,
  foreign key (business_id, product_id) references app.products (business_id, id) on delete set null (product_id)
);

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------

create table app.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  product_id uuid not null,
  variant_id uuid,
  quantity_delta int not null check (quantity_delta <> 0),
  reason text not null check (reason in ('initial', 'purchase', 'adjustment', 'damaged', 'order_deduct', 'order_restore', 'return')),
  order_id uuid,
  order_item_id uuid,
  note text,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (business_id, product_id) references app.products (business_id, id) on delete cascade,
  foreign key (business_id, variant_id) references app.product_variants (business_id, id) on delete cascade,
  foreign key (business_id, order_id) references app.orders (business_id, id) on delete set null (order_id)
);
create index inventory_movements_product_idx on app.inventory_movements (product_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Delivery
-- ---------------------------------------------------------------------------

create table app.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  governorate text not null check (governorate in ('capital', 'hawalli', 'farwaniya', 'ahmadi', 'jahra', 'mubarak_al_kabeer')),
  area text,                               -- null = whole governorate
  fee_minor bigint not null check (fee_minor >= 0),
  is_active boolean not null default true,
  unique nulls not distinct (business_id, governorate, area)
);

-- ---------------------------------------------------------------------------
-- Communication
-- ---------------------------------------------------------------------------

create table app.message_templates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  key text not null check (key in ('order_confirmation', 'payment_reminder', 'order_ready', 'out_for_delivery', 'invoice')),
  language text not null check (language in ('ar', 'en')),
  body text not null check (length(body) between 1 and 2000),
  updated_at timestamptz not null default now(),
  unique (business_id, key, language)
);

-- Records that a WhatsApp link was opened or a message copied. It never means "delivered".
create table app.communication_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  order_id uuid,
  customer_id uuid,
  channel text not null default 'whatsapp',
  template_key text,
  action text not null check (action in ('link_opened', 'copied', 'shared')),
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now(),
  foreign key (business_id, order_id) references app.orders (business_id, id) on delete cascade
);

create table app.notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  user_id uuid references app.profiles (id),     -- null = every member allowed to see the link
  type text not null,
  title_ar text not null,
  title_en text not null,
  body_ar text,
  body_en text,
  link text,
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, dedupe_key)
);
create index notifications_business_idx on app.notifications (business_id, created_at desc);

create table app.notification_preferences (
  user_id uuid not null references app.profiles (id) on delete cascade,
  business_id uuid not null references app.businesses (id) on delete cascade,
  type text not null,
  channel text not null check (channel in ('in_app', 'email', 'push')),
  enabled boolean not null,
  primary key (user_id, business_id, type, channel)
);

-- ---------------------------------------------------------------------------
-- Public links (invoice, order tracking, quotation). Only a SHA-256 hash of the token is stored.
-- ---------------------------------------------------------------------------

create table app.public_access_tokens (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.businesses (id) on delete cascade,
  resource_type text not null check (resource_type in ('invoice', 'order', 'quotation')),
  resource_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_accessed_at timestamptz,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now()
);
create index public_access_tokens_resource_idx on app.public_access_tokens (business_id, resource_type, resource_id);

-- ---------------------------------------------------------------------------
-- SaaS billing (Daftar's own subscriptions; completely separate from merchant payments)
-- ---------------------------------------------------------------------------

create table app.plans (
  id text primary key check (id ~ '^[a-z_]+$'),
  name_ar text not null,
  name_en text not null,
  price_monthly_minor bigint not null check (price_monthly_minor >= 0),
  price_yearly_minor bigint not null check (price_yearly_minor >= 0),
  currency char(3) not null default 'KWD',
  limits jsonb not null,           -- {"ordersPerMonth": 20, "products": 25, "users": 1, "businesses": 1}
  features text[] not null,
  is_public boolean not null default true,
  sort int not null
);

-- One subscription per account (owner); it covers every business the account owns.
create table app.subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app.profiles (id),
  plan_id text not null references app.plans (id),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year')),
  current_period_start timestamptz not null,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  grace_until timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  coupon_id uuid,
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index subscriptions_owner_current_key on app.subscriptions (owner_id)
  where status in ('trialing', 'active', 'past_due');
create trigger subscriptions_updated_at before update on app.subscriptions for each row execute function app.tg_set_updated_at();

create table app.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  percent_off int check (percent_off between 1 and 100),
  amount_off_minor bigint check (amount_off_minor > 0),
  duration text not null check (duration in ('once', 'repeating', 'forever')),
  duration_months int check (duration_months > 0),
  max_redemptions int check (max_redemptions > 0),
  redeemed_count int not null default 0,
  valid_until timestamptz,
  applies_to_plans text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((percent_off is null) <> (amount_off_minor is null))
);

create table app.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references app.coupons (id),
  owner_id uuid not null references app.profiles (id),
  subscription_id uuid references app.subscriptions (id),
  created_at timestamptz not null default now(),
  unique (coupon_id, owner_id)
);

create table app.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  owner_id uuid not null references app.profiles (id),
  subscription_id uuid not null references app.subscriptions (id),
  plan_id text not null references app.plans (id),
  billing_interval text not null,
  amount_minor bigint not null check (amount_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  currency char(3) not null default 'KWD',
  status text not null check (status in ('open', 'paid', 'failed', 'void')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  provider text,
  provider_invoice_id text,
  payment_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index subscription_invoices_provider_key on app.subscription_invoices (provider, provider_invoice_id)
  where provider_invoice_id is not null;
create trigger subscription_invoices_updated_at before update on app.subscription_invoices for each row execute function app.tg_set_updated_at();

create table app.billing_transactions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references app.profiles (id),
  subscription_invoice_id uuid references app.subscription_invoices (id),
  provider text not null,
  provider_transaction_id text not null,
  amount_minor bigint not null,
  currency char(3) not null,
  status text not null check (status in ('succeeded', 'failed', 'refunded')),
  raw jsonb,
  created_at timestamptz not null default now(),
  unique (provider, provider_transaction_id)
);

-- Webhook deliveries are stored once per provider event id, so duplicates are no-ops.
create table app.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  error text,
  attempts int not null default 0,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)
);

-- ---------------------------------------------------------------------------
-- Platform administration and operations
-- ---------------------------------------------------------------------------

create table app.audit_logs (
  id bigint generated always as identity primary key,
  business_id uuid references app.businesses (id) on delete cascade,
  actor_id uuid,
  action text not null,
  entity_type text,
  entity_id uuid,
  data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_business_idx on app.audit_logs (business_id, created_at desc);
create index audit_logs_entity_idx on app.audit_logs (entity_type, entity_id);

create or replace function app.tg_append_only() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.allow_purge', true) = 'on' then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end
$$;
create trigger audit_logs_append_only before update or delete on app.audit_logs
  for each row execute function app.tg_append_only();
create trigger order_status_history_append_only before update or delete on app.order_status_history
  for each row execute function app.tg_append_only();

create table app.support_tickets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references app.businesses (id) on delete set null,
  user_id uuid not null references app.profiles (id),
  subject text not null check (length(subject) between 3 and 200),
  status text not null default 'open' check (status in ('open', 'pending', 'closed')),
  priority text not null default 'normal' check (priority in ('normal', 'high')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger support_tickets_updated_at before update on app.support_tickets for each row execute function app.tg_set_updated_at();

create table app.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references app.support_tickets (id) on delete cascade,
  author_id uuid not null references app.profiles (id),
  is_staff boolean not null default false,
  body text not null check (length(body) between 1 and 8000),
  created_at timestamptz not null default now()
);

create table app.announcements (
  id uuid primary key default gen_random_uuid(),
  title_ar text not null,
  title_en text not null,
  body_ar text not null,
  body_en text not null,
  level text not null default 'info' check (level in ('info', 'warning', 'critical')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  is_active boolean not null default true,
  created_by uuid references app.profiles (id),
  created_at timestamptz not null default now()
);

create table app.feature_flags (
  key text primary key check (key ~ '^[a-z0-9_.]+$'),
  description text not null,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Time-limited, justified support access to one merchant (audited).
create table app.admin_access_grants (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references app.profiles (id),
  business_id uuid not null references app.businesses (id) on delete cascade,
  reason text not null check (length(reason) >= 10),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table app.background_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  dedupe_key text not null unique,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  max_attempts int not null default 5,
  last_error text,
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index background_jobs_due_idx on app.background_jobs (run_at) where status in ('queued', 'failed');

-- Fixed-window rate limiting without extra infrastructure (login, register, public links).
create table app.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);

create or replace function app.rate_limit_hit(p_key text, p_window_seconds int, p_max int) returns boolean
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits int;
begin
  insert into app.rate_limits as r (key, window_start, hits) values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  return v_hits <= p_max;
end
$$;
