-- Documents: quotation decisions and the public mini storefront. Additive only.
-- Invoices, quotations, quotation items and public links (hash-only tokens) already exist in the
-- foundation migration; public pages resolve tokens with app.resolve_public_token().

-- When a quotation was sent, and when (and how) the customer's decision was recorded.
alter table app.quotations
  add column if not exists sent_at timestamptz,
  add column if not exists decided_at timestamptz,
  add column if not exists decided_via text check (decided_via is null or decided_via in ('public_link', 'merchant'));

create index if not exists quotations_business_created_idx on app.quotations (business_id, created_at desc);
create index if not exists quotation_items_quotation_idx on app.quotation_items (quotation_id);
create index if not exists invoices_business_created_idx on app.invoices (business_id, created_at desc);

-- Mini storefront: one per business, shown at /s/<business slug> while enabled.
-- product_ids keeps the merchant's chosen order; only active products of the same business are shown.
create table if not exists app.storefronts (
  business_id uuid primary key references app.businesses (id) on delete cascade,
  is_enabled boolean not null default false,
  intro text check (intro is null or length(intro) <= 1000),
  whatsapp text check (whatsapp is null or whatsapp ~ '^\+[1-9]\d{6,14}$'),
  product_ids uuid[] not null default '{}' check (cardinality(product_ids) <= 200),
  updated_at timestamptz not null default now()
);
create trigger storefronts_updated_at before update on app.storefronts
  for each row execute function app.tg_set_updated_at();

alter table app.storefronts enable row level security;
create policy storefronts_read on app.storefronts for select to app_user
  using (app.is_member(business_id));
create policy storefronts_insert on app.storefronts for insert to app_user
  with check (app.has_permission(business_id, 'business.manage'));
create policy storefronts_update on app.storefronts for update to app_user
  using (app.has_permission(business_id, 'business.manage'))
  with check (app.has_permission(business_id, 'business.manage'));
create policy storefronts_delete on app.storefronts for delete to app_user
  using (app.has_permission(business_id, 'business.manage'));

grant select, insert, update, delete on app.storefronts to app_user;
