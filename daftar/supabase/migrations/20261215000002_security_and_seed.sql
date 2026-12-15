-- Row Level Security, grants, reference data and SECURITY DEFINER entry points.

-- ---------------------------------------------------------------------------
-- Reference data: permissions, roles, plans
-- ---------------------------------------------------------------------------

insert into app.permissions (key, description) values
  ('business.manage', 'Edit business settings'),
  ('business.delete', 'Delete the business'),
  ('billing.manage', 'Manage the Daftar subscription'),
  ('team.manage', 'Invite and manage team members'),
  ('data.export', 'Export business data'),
  ('orders.read', 'See all orders'),
  ('orders.read_assigned', 'See orders assigned to me'),
  ('orders.write', 'Create and edit orders'),
  ('orders.status', 'Update the status of orders I can see'),
  ('customers.read', 'See customers'),
  ('customers.write', 'Create and edit customers'),
  ('products.read', 'See products'),
  ('products.write', 'Create and edit products'),
  ('products.costs', 'See product costs and margins'),
  ('inventory.read', 'See stock levels'),
  ('inventory.write', 'Adjust stock'),
  ('payments.read', 'See payments and balances'),
  ('payments.write', 'Record payments and refunds'),
  ('expenses.read', 'See expenses'),
  ('expenses.write', 'Record expenses'),
  ('invoices.read', 'See invoices and quotations'),
  ('invoices.write', 'Issue invoices and quotations'),
  ('reports.financial', 'See financial reports and profit'),
  ('deliveries.read_assigned', 'See deliveries assigned to me'),
  ('deliveries.update', 'Update delivery status');

insert into app.roles (key, sort) values
  ('owner', 1), ('manager', 2), ('sales', 3), ('preparation', 4), ('driver', 5), ('accountant', 6);

insert into app.role_permissions (role, permission)
select 'owner', key from app.permissions;

insert into app.role_permissions (role, permission) values
  ('manager', 'orders.read'), ('manager', 'orders.write'), ('manager', 'orders.status'),
  ('manager', 'customers.read'), ('manager', 'customers.write'),
  ('manager', 'products.read'), ('manager', 'products.write'), ('manager', 'products.costs'),
  ('manager', 'inventory.read'), ('manager', 'inventory.write'),
  ('manager', 'payments.read'), ('manager', 'payments.write'),
  ('manager', 'expenses.read'), ('manager', 'expenses.write'),
  ('manager', 'invoices.read'), ('manager', 'invoices.write'),
  ('manager', 'reports.financial'), ('manager', 'deliveries.update'),
  ('sales', 'orders.read'), ('sales', 'orders.write'), ('sales', 'orders.status'),
  ('sales', 'customers.read'), ('sales', 'customers.write'),
  ('sales', 'products.read'), ('sales', 'inventory.read'),
  ('sales', 'payments.read'), ('sales', 'payments.write'),
  ('sales', 'invoices.read'), ('sales', 'invoices.write'),
  ('preparation', 'orders.read_assigned'), ('preparation', 'orders.status'), ('preparation', 'products.read'),
  ('driver', 'deliveries.read_assigned'), ('driver', 'deliveries.update'),
  ('accountant', 'orders.read'), ('accountant', 'customers.read'),
  ('accountant', 'products.read'), ('accountant', 'products.costs'), ('accountant', 'inventory.read'),
  ('accountant', 'payments.read'), ('accountant', 'payments.write'),
  ('accountant', 'expenses.read'), ('accountant', 'expenses.write'),
  ('accountant', 'invoices.read'), ('accountant', 'reports.financial'), ('accountant', 'data.export');

-- Experimental launch pricing (KWD, 3 decimals). Yearly = 10 × monthly (two months free).
-- null limit = unlimited (fair use). Features list only what is implemented.
insert into app.plans (id, name_ar, name_en, price_monthly_minor, price_yearly_minor, limits, features, sort) values
  ('free', 'مجاني', 'Free', 0, 0,
   '{"ordersPerMonth": 20, "products": 25, "users": 1, "businesses": 1}',
   array['dashboard', 'customers', 'invoices', 'whatsapp', 'export'], 1),
  ('starter', 'المبتدئ', 'Starter', 4990, 49900,
   '{"ordersPerMonth": 200, "products": 150, "users": 1, "businesses": 1}',
   array['dashboard', 'customers', 'invoices', 'whatsapp', 'export', 'expenses', 'profit', 'payments',
         'calendar', 'reports', 'invoice_branding'], 2),
  ('business', 'الأعمال', 'Business', 9990, 99900,
   '{"ordersPerMonth": null, "products": null, "users": 3, "businesses": 1}',
   array['dashboard', 'customers', 'invoices', 'whatsapp', 'export', 'expenses', 'profit', 'payments',
         'calendar', 'reports', 'invoice_branding', 'inventory', 'advanced_reports', 'segments',
         'invoice_themes', 'recurring_expenses', 'csv_import', 'team', 'priority_support'], 3),
  ('pro', 'الاحترافي', 'Pro', 19990, 199900,
   '{"ordersPerMonth": null, "products": null, "users": 10, "businesses": 3}',
   array['dashboard', 'customers', 'invoices', 'whatsapp', 'export', 'expenses', 'profit', 'payments',
         'calendar', 'reports', 'invoice_branding', 'inventory', 'advanced_reports', 'segments',
         'invoice_themes', 'recurring_expenses', 'csv_import', 'team', 'priority_support',
         'custom_permissions', 'multi_business', 'extended_audit'], 4);

insert into app.feature_flags (key, description, enabled) values
  ('storefront', 'Public mini storefront (phase 2)', false),
  ('ai_assistant', 'AI features (phase 3)', false),
  ('online_payments', 'Integrated merchant payment collection', false);

-- ---------------------------------------------------------------------------
-- Grants: app_user can reach the tables; RLS decides which rows.
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on all tables in schema app to app_user;
grant usage, select on all sequences in schema app to app_user;
grant execute on all functions in schema app to app_user;
revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to app_user;

-- Reference and platform tables are read-only (or invisible) for app_user.
revoke insert, update, delete on app.permissions, app.roles, app.role_permissions, app.plans,
  app.feature_flags, app.coupons, app.webhook_events, app.billing_transactions, app.background_jobs,
  app.rate_limits, app.admin_access_grants, app.business_counters, app.usage_counters,
  app.subscription_invoices, app.subscriptions, app.coupon_redemptions, app.announcements
  from app_user;
revoke select on app.webhook_events, app.billing_transactions, app.background_jobs, app.rate_limits,
  app.admin_access_grants, app.coupons, app.coupon_redemptions
  from app_user;
revoke update, delete on app.audit_logs, app.order_status_history from app_user;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'businesses', 'business_settings', 'business_members', 'invitations', 'business_counters',
    'usage_counters', 'customers', 'customer_addresses', 'customer_tags', 'customer_tag_assignments',
    'customer_notes', 'product_categories', 'products', 'product_variants', 'orders', 'order_items',
    'order_status_history', 'order_attachments', 'payments', 'expense_categories', 'recurring_expenses',
    'expenses', 'invoices', 'quotations', 'quotation_items', 'inventory_movements', 'delivery_zones',
    'message_templates', 'communication_events', 'notifications', 'notification_preferences',
    'public_access_tokens', 'plans', 'subscriptions', 'coupons', 'coupon_redemptions',
    'subscription_invoices', 'billing_transactions', 'webhook_events', 'audit_logs', 'support_tickets',
    'support_messages', 'announcements', 'feature_flags', 'admin_access_grants', 'background_jobs',
    'rate_limits', 'permissions', 'roles', 'role_permissions'
  ] loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end
$$;

-- Reference data readable by any signed-in session.
create policy permissions_read on app.permissions for select to app_user using (true);
create policy roles_read on app.roles for select to app_user using (true);
create policy role_permissions_read on app.role_permissions for select to app_user using (true);
create policy plans_read on app.plans for select to app_user using (true);
create policy feature_flags_read on app.feature_flags for select to app_user using (true);
create policy announcements_read on app.announcements for select to app_user
  using (is_active and starts_at <= now() and (ends_at is null or ends_at > now()));

-- Profiles: yourself, and co-members' names (team list).
create policy profiles_self on app.profiles for all to app_user
  using (id = app.current_user_id()) with check (id = app.current_user_id());
create policy profiles_comembers on app.profiles for select to app_user
  using (exists (
    select 1 from app.business_members mine
    join app.business_members theirs on theirs.business_id = mine.business_id
    where mine.user_id = app.current_user_id() and mine.status = 'active' and theirs.user_id = profiles.id
  ));

-- Businesses: created only through app.create_business().
create policy businesses_read on app.businesses for select to app_user using (app.is_member(id));
create policy businesses_update on app.businesses for update to app_user
  using (app.has_permission(id, 'business.manage')) with check (app.has_permission(id, 'business.manage'));

create policy business_settings_read on app.business_settings for select to app_user using (app.is_member(business_id));
create policy business_settings_write on app.business_settings for update to app_user
  using (app.has_permission(business_id, 'business.manage')) with check (app.has_permission(business_id, 'business.manage'));

create policy members_read on app.business_members for select to app_user using (app.is_member(business_id));
create policy members_write on app.business_members for all to app_user
  using (app.has_permission(business_id, 'team.manage') and role <> 'owner')
  with check (app.has_permission(business_id, 'team.manage') and role <> 'owner');

create policy invitations_rw on app.invitations for all to app_user
  using (app.has_permission(business_id, 'team.manage')) with check (app.has_permission(business_id, 'team.manage'));

create policy usage_read on app.usage_counters for select to app_user using (app.is_member(business_id));
create policy counters_read on app.business_counters for select to app_user using (app.is_member(business_id));

-- Helper to declare the standard read/write policy pair for a tenant table.
create or replace function app._tenant_policies(p_table text, p_read text, p_write text) returns void
language plpgsql
as $$
begin
  execute format('create policy %I on app.%I for select to app_user using (app.has_permission(business_id, %L))',
    p_table || '_read', p_table, p_read);
  execute format('create policy %I on app.%I for insert to app_user with check (app.has_permission(business_id, %L))',
    p_table || '_insert', p_table, p_write);
  execute format('create policy %I on app.%I for update to app_user using (app.has_permission(business_id, %L)) with check (app.has_permission(business_id, %L))',
    p_table || '_update', p_table, p_write, p_write);
  execute format('create policy %I on app.%I for delete to app_user using (app.has_permission(business_id, %L))',
    p_table || '_delete', p_table, p_write);
end
$$;

select app._tenant_policies('customers', 'customers.read', 'customers.write');
select app._tenant_policies('customer_addresses', 'customers.read', 'customers.write');
select app._tenant_policies('customer_tags', 'customers.read', 'customers.write');
select app._tenant_policies('customer_tag_assignments', 'customers.read', 'customers.write');
select app._tenant_policies('customer_notes', 'customers.read', 'customers.write');
select app._tenant_policies('product_categories', 'products.read', 'products.write');
select app._tenant_policies('products', 'products.read', 'products.write');
select app._tenant_policies('product_variants', 'products.read', 'products.write');
select app._tenant_policies('payments', 'payments.read', 'payments.write');
select app._tenant_policies('expense_categories', 'expenses.read', 'expenses.write');
select app._tenant_policies('recurring_expenses', 'expenses.read', 'expenses.write');
select app._tenant_policies('expenses', 'expenses.read', 'expenses.write');
select app._tenant_policies('invoices', 'invoices.read', 'invoices.write');
select app._tenant_policies('quotations', 'invoices.read', 'invoices.write');
select app._tenant_policies('quotation_items', 'invoices.read', 'invoices.write');
select app._tenant_policies('inventory_movements', 'inventory.read', 'inventory.write');
select app._tenant_policies('delivery_zones', 'orders.read', 'business.manage');
select app._tenant_policies('message_templates', 'orders.read', 'business.manage');
select app._tenant_policies('public_access_tokens', 'invoices.read', 'invoices.write');
drop function app._tenant_policies(text, text, text);

-- Orders: full readers, plus preparation staff and drivers for orders assigned to them.
create or replace function app.can_read_order(p_business uuid, p_assigned uuid, p_driver uuid) returns boolean
language sql stable
as $$
  select app.has_permission(p_business, 'orders.read')
      or (p_assigned = app.current_user_id() and app.has_permission(p_business, 'orders.read_assigned'))
      or (p_driver = app.current_user_id() and app.has_permission(p_business, 'deliveries.read_assigned'))
$$;

create policy orders_read on app.orders for select to app_user
  using (deleted_at is null and app.can_read_order(business_id, assigned_to, driver_id)
         or (deleted_at is not null and app.has_permission(business_id, 'orders.write')));
create policy orders_insert on app.orders for insert to app_user
  with check (app.has_permission(business_id, 'orders.write'));
create policy orders_update on app.orders for update to app_user
  using (app.has_permission(business_id, 'orders.write')
         or (app.has_permission(business_id, 'orders.status') and app.can_read_order(business_id, assigned_to, driver_id))
         or (driver_id = app.current_user_id() and app.has_permission(business_id, 'deliveries.update')))
  with check (app.is_member(business_id));
-- Orders are soft-deleted; hard deletes only happen when a whole business is purged.

create policy order_items_read on app.order_items for select to app_user
  using (exists (select 1 from app.orders o where o.id = order_id));
create policy order_items_write on app.order_items for all to app_user
  using (app.has_permission(business_id, 'orders.write')
         or (app.has_permission(business_id, 'inventory.write') and app.has_permission(business_id, 'orders.status')))
  with check (app.has_permission(business_id, 'orders.write')
         or (app.has_permission(business_id, 'inventory.write') and app.has_permission(business_id, 'orders.status')));

create policy order_status_history_read on app.order_status_history for select to app_user
  using (exists (select 1 from app.orders o where o.id = order_id));
create policy order_status_history_insert on app.order_status_history for insert to app_user
  with check (app.is_member(business_id));

create policy order_attachments_read on app.order_attachments for select to app_user
  using (exists (select 1 from app.orders o where o.id = order_id));
create policy order_attachments_write on app.order_attachments for all to app_user
  using (app.has_permission(business_id, 'orders.write')) with check (app.has_permission(business_id, 'orders.write'));

create policy communication_events_read on app.communication_events for select to app_user
  using (app.has_permission(business_id, 'orders.read'));
create policy communication_events_insert on app.communication_events for insert to app_user
  with check (app.is_member(business_id) and created_by = app.current_user_id());

create policy notifications_read on app.notifications for select to app_user
  using (app.is_member(business_id) and (user_id is null or user_id = app.current_user_id()));
create policy notifications_update on app.notifications for update to app_user
  using (app.is_member(business_id) and (user_id is null or user_id = app.current_user_id()))
  with check (app.is_member(business_id));

create policy notification_preferences_self on app.notification_preferences for all to app_user
  using (user_id = app.current_user_id() and app.is_member(business_id))
  with check (user_id = app.current_user_id() and app.is_member(business_id));

create policy audit_logs_read on app.audit_logs for select to app_user
  using (business_id is not null and app.has_permission(business_id, 'business.manage'));
create policy audit_logs_insert on app.audit_logs for insert to app_user
  with check (actor_id = app.current_user_id() and (business_id is null or app.is_member(business_id)));

create policy subscriptions_owner on app.subscriptions for select to app_user using (owner_id = app.current_user_id());
create policy subscription_invoices_owner on app.subscription_invoices for select to app_user using (owner_id = app.current_user_id());

create policy support_tickets_own on app.support_tickets for all to app_user
  using (user_id = app.current_user_id()) with check (user_id = app.current_user_id());
create policy support_messages_own on app.support_messages for all to app_user
  using (exists (select 1 from app.support_tickets t where t.id = ticket_id and t.user_id = app.current_user_id()))
  with check (author_id = app.current_user_id() and not is_staff
              and exists (select 1 from app.support_tickets t where t.id = ticket_id and t.user_id = app.current_user_id()));

-- ---------------------------------------------------------------------------
-- Entry points
-- ---------------------------------------------------------------------------

create or replace function app.seed_business_defaults(p_business uuid) returns void
language plpgsql security definer set search_path = app, pg_temp
as $$
begin
  insert into app.expense_categories (business_id, key, name_ar, name_en, kind, sort) values
    (p_business, 'inventory', 'مشتريات بضاعة', 'Inventory purchases', 'stock', 1),
    (p_business, 'ingredients', 'مواد خام ومكونات', 'Ingredients', 'stock', 2),
    (p_business, 'packaging', 'تغليف', 'Packaging', 'stock', 3),
    (p_business, 'delivery', 'توصيل', 'Delivery', 'operating', 4),
    (p_business, 'advertising', 'إعلانات', 'Advertising', 'operating', 5),
    (p_business, 'instagram_ads', 'إعلانات إنستغرام', 'Instagram promotions', 'operating', 6),
    (p_business, 'salaries', 'رواتب', 'Salaries', 'operating', 7),
    (p_business, 'rent', 'إيجار', 'Rent', 'operating', 8),
    (p_business, 'utilities', 'كهرباء وماء وإنترنت', 'Utilities', 'operating', 9),
    (p_business, 'equipment', 'معدات', 'Equipment', 'operating', 10),
    (p_business, 'subscriptions', 'اشتراكات', 'Subscription fees', 'operating', 11),
    (p_business, 'payment_fees', 'رسوم الدفع', 'Payment fees', 'operating', 12),
    (p_business, 'maintenance', 'صيانة', 'Maintenance', 'operating', 13),
    (p_business, 'transportation', 'مواصلات', 'Transportation', 'operating', 14),
    (p_business, 'other', 'أخرى', 'Other', 'operating', 15)
  on conflict do nothing;
end
$$;

-- Creates a business owned by the current user, with its owner membership, settings and defaults.
create or replace function app.create_business(
  p_name text,
  p_slug text,
  p_category text,
  p_country char(2),
  p_currency char(3),
  p_timezone text,
  p_locale text,
  p_channels text[],
  p_is_demo boolean default false
) returns uuid
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
declare
  v_user uuid := app.current_user_id();
  v_business uuid;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into app.businesses (owner_id, name, slug, category, country, currency, timezone, locale, sales_channels, is_demo)
  values (v_user, p_name, p_slug, p_category, p_country, p_currency, p_timezone, p_locale, coalesce(p_channels, '{}'), p_is_demo)
  returning id into v_business;
  insert into app.business_members (business_id, user_id, role) values (v_business, v_user, 'owner');
  insert into app.business_settings (business_id) values (v_business);
  perform app.seed_business_defaults(v_business);
  return v_business;
end
$$;

-- The plan that applies to a business = its owner's current subscription.
create or replace function app.business_subscription(p_business uuid)
returns table (
  owner_id uuid, plan_id text, status text, trial_ends_at timestamptz, current_period_end timestamptz,
  grace_until timestamptz, cancel_at_period_end boolean, limits jsonb, features text[], is_demo boolean
)
language sql stable security definer set search_path = app, pg_temp
as $$
  select b.owner_id, s.plan_id, s.status, s.trial_ends_at, s.current_period_end, s.grace_until,
         s.cancel_at_period_end, p.limits, p.features, b.is_demo
  from app.businesses b
  left join app.subscriptions s on s.owner_id = b.owner_id and s.status in ('trialing', 'active', 'past_due')
  left join app.plans p on p.id = s.plan_id
  where b.id = p_business and app.is_member(p_business)
$$;

-- Public link resolution (no signed-in user). Returns only what the public page shows.
create or replace function app.resolve_public_token(p_token_hash text, p_type text)
returns table (business_id uuid, resource_id uuid)
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
begin
  return query
  update app.public_access_tokens t
     set last_accessed_at = now()
   where t.token_hash = p_token_hash
     and t.resource_type = p_type
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > now())
  returning t.business_id, t.resource_id;
end
$$;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to app_user;
