-- Stock side effects of orders, done atomically and idempotently in the database.
-- order_items.stock_deducted is flipped with a row lock, so the same item can never be
-- deducted (or restored) twice, even with concurrent requests.

create or replace function app.order_stock(p_order uuid, p_action text) returns int
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
declare
  v_business uuid;
  v_enabled boolean;
  r record;
  v_count int := 0;
begin
  if p_action not in ('deduct', 'restore', 'return') then
    raise exception 'invalid stock action %', p_action using errcode = '22023';
  end if;
  select o.business_id into v_business from app.orders o where o.id = p_order;
  if v_business is null then
    return 0;
  end if;
  if not (app.has_permission(v_business, 'orders.write') or app.has_permission(v_business, 'orders.status')
          or app.has_permission(v_business, 'inventory.write') or app.has_permission(v_business, 'deliveries.update')) then
    raise exception 'not allowed to change stock' using errcode = '42501';
  end if;

  if p_action = 'deduct' then
    select s.inventory_enabled into v_enabled from app.business_settings s where s.business_id = v_business;
    if not coalesce(v_enabled, false) then
      return 0;
    end if;
    for r in
      update app.order_items i set stock_deducted = true
      from app.products p
      where i.order_id = p_order and i.stock_deducted = false and p.id = i.product_id and p.track_inventory
      returning i.id, i.product_id, i.variant_id, i.quantity
    loop
      if r.variant_id is not null then
        update app.product_variants set stock_quantity = stock_quantity - r.quantity where id = r.variant_id;
      else
        update app.products set stock_quantity = stock_quantity - r.quantity where id = r.product_id;
      end if;
      insert into app.inventory_movements (business_id, product_id, variant_id, quantity_delta, reason, order_id, order_item_id, created_by)
      values (v_business, r.product_id, r.variant_id, -r.quantity, 'order_deduct', p_order, r.id, app.current_user_id());
      v_count := v_count + 1;
    end loop;
  else
    for r in
      update app.order_items i set stock_deducted = false
      where i.order_id = p_order and i.stock_deducted = true and i.product_id is not null
      returning i.id, i.product_id, i.variant_id, i.quantity
    loop
      if r.variant_id is not null then
        update app.product_variants set stock_quantity = stock_quantity + r.quantity where id = r.variant_id;
      else
        update app.products set stock_quantity = stock_quantity + r.quantity where id = r.product_id;
      end if;
      insert into app.inventory_movements (business_id, product_id, variant_id, quantity_delta, reason, order_id, order_item_id, created_by)
      values (v_business, r.product_id, r.variant_id, r.quantity,
              case when p_action = 'return' then 'return' else 'order_restore' end, p_order, r.id, app.current_user_id());
      v_count := v_count + 1;
    end loop;
  end if;
  return v_count;
end
$$;

-- Manual stock changes (purchases, counts, damage) by staff with inventory.write.
create or replace function app.adjust_stock(
  p_product uuid, p_variant uuid, p_delta int, p_reason text, p_note text
) returns int
language plpgsql volatile security definer set search_path = app, pg_temp
as $$
declare
  v_business uuid;
  v_new int;
begin
  if p_reason not in ('initial', 'purchase', 'adjustment', 'damaged', 'return') then
    raise exception 'invalid reason %', p_reason using errcode = '22023';
  end if;
  if p_delta = 0 then
    raise exception 'quantity must not be zero' using errcode = '22023';
  end if;
  select business_id into v_business from app.products where id = p_product and deleted_at is null;
  if v_business is null or not app.has_permission(v_business, 'inventory.write') then
    raise exception 'not allowed to change stock' using errcode = '42501';
  end if;
  if p_variant is not null then
    update app.product_variants set stock_quantity = stock_quantity + p_delta
    where id = p_variant and product_id = p_product returning stock_quantity into v_new;
    if v_new is null then
      raise exception 'variant not found' using errcode = '22023';
    end if;
  else
    update app.products set stock_quantity = stock_quantity + p_delta where id = p_product returning stock_quantity into v_new;
  end if;
  insert into app.inventory_movements (business_id, product_id, variant_id, quantity_delta, reason, note, created_by)
  values (v_business, p_product, p_variant, p_delta, p_reason, p_note, app.current_user_id());
  return v_new;
end
$$;

revoke execute on function app.order_stock(uuid, text), app.adjust_stock(uuid, uuid, int, text, text) from public;
grant execute on function app.order_stock(uuid, text), app.adjust_stock(uuid, uuid, int, text, text) to app_user;

-- Private storage bucket for logos, receipts, attachments (Supabase only).
-- Objects are reached through short-lived signed URLs created by the server after a permission check.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('daftar-private', 'daftar-private', false, 10485760,
            array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
    on conflict (id) do nothing;
  end if;
end
$$;
