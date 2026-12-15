# Database

PostgreSQL 17 on Supabase. Everything Daftar owns lives in the **`app` schema**, which is *not* exposed through
the Supabase Data API (PostgREST): the browser never queries tables directly. The Next.js server connects with
postgres.js (`src/server/db.ts`) and runs every user request inside a transaction as the restricted role
`app_user`, so Row Level Security applies to every statement.

## Migrations

`supabase/migrations/*.sql`, applied in filename order:

| File | Contents |
|---|---|
| `20261215000001_foundation.sql` | schema, `app_user` role, helper functions, all core tables, triggers |
| `20261215000002_security_and_seed.sql` | grants, RLS policies, permissions/roles/plans seed, `create_business`, `business_subscription`, `resolve_public_token` |
| `20261215000003_inventory_and_storage.sql` | `order_stock`, `adjust_stock`, private storage bucket |
| `202612160001xx…` | module migrations (customers, products, documents, billing, …) |

Rules: never edit an applied migration; add a new one. New tables must `enable row level security`, get policies
and grants for `app_user`. Locally: `npm run db:reset` (rebuild) or `npm run db:migrate` (apply new files).
Production: `npx supabase link --project-ref <ref>` then `npx supabase db push` (see DEPLOYMENT.md).

## Tenancy model

- `profiles` (one per Supabase auth user) → `business_members` (role per business) → `businesses`.
- Every tenant table has `business_id`; composite foreign keys `(business_id, id)` make cross-tenant references
  impossible (an order can only point at a customer of the same business).
- `app.current_user_id()` reads the transaction setting `app.user_id` set by `withUser()`.
- `app.has_permission(business, permission)` checks the member's role permissions plus per-member extra/revoked
  permissions; a suspended business keeps only `*.read` permissions.
- `app.can_read_order()` lets preparation staff and drivers read only orders assigned to them.
- Policies: one select/insert/update/delete policy per table built from these functions (113 policies). The
  services also filter by `business_id` and check permissions (defence in depth).
- `withSystem()` (owner connection, RLS bypassed) is used only for cron jobs, verified webhooks, public token
  pages after the token is resolved, and platform-admin aggregates.

## Main tables

- **Accounts & tenancy:** profiles, businesses, business_settings, business_members, invitations, roles, permissions,
  role_permissions, business_counters (order/invoice numbering), usage_counters (plan usage per month).
- **CRM:** customers (E.164 phone unique per business), customer_addresses (Kuwait fields: governorate, area, block,
  street, avenue, building, floor, apartment, PACI number, landmark, maps URL), customer_tags, customer_tag_assignments,
  customer_notes.
- **Catalogue & stock:** product_categories, products (cost nullable = unknown), product_variants, inventory_movements.
- **Orders:** orders (amount columns + derived payment/profit columns with CHECK identities), order_items
  (snapshotted price and cost, `stock_deducted`), order_status_history (append-only, written by trigger),
  order_attachments, communication_events (WhatsApp link opened/copied — never "delivered").
- **Money (System B, merchant's own records):** payments (append-only ledger; void instead of edit), expenses,
  expense_categories (`operating` vs `stock`), recurring_expenses.
- **Documents:** invoices (immutable snapshot JSON, trigger-enforced), quotations, quotation_items,
  public_access_tokens (SHA-256 hashes only, expiry, revocation).
- **Platform (System A, Daftar billing):** plans, subscriptions (per owner), coupons, coupon_redemptions,
  subscription_invoices, billing_transactions, webhook_events (unique per provider event id → idempotent webhooks).
- **Operations:** notifications (unique `dedupe_key`), notification_preferences, audit_logs (append-only),
  support_tickets, support_messages, announcements, feature_flags, admin_access_grants, background_jobs, rate_limits.

## Guarantees enforced in the database

- Money columns are `bigint` minor units with non-negative checks and the order identities as CHECK constraints.
- Payments: amounts/kind/method/date immutable; delete blocked (trigger). Issued invoices immutable.
- audit_logs and order_status_history: append-only. Hard deletes are only possible inside a transaction that sets
  `app.allow_purge = on` (used when an owner deletes a demo business or for retention jobs).
- Numbering: `app.next_counter()` upserts a per-business, per-year counter row, so concurrent orders never get the
  same number (tested with 12 parallel creates).
- Plan usage: `app.consume_usage()` increments atomically and raises `PLAN_LIMIT:<metric>`; the increment rolls back
  with the failing transaction.
- Idempotency: `orders.client_request_id`, `payments.idempotency_key`, `webhook_events (provider, event_id)`.

## Security-definer functions

`create_business`, `seed_business_defaults`, `next_counter`, `consume_usage`, `order_stock`, `adjust_stock`,
`business_subscription`, `resolve_public_token`, `rate_limit_hit`, `tg_order_status_history`. Each sets
`search_path = app, pg_temp`, checks membership/permissions itself, and `execute` is granted only to `app_user`.

## Indexes

Tenant tables are indexed on `(business_id, …)` for their list screens (orders by status/date/delivery date,
customers by phone/name, payments by paid_at, expenses by spent_on). Check `\di app.*` for the full list and add
indexes with new query patterns (EXPLAIN them against the demo data first).
