-- Customers (mini CRM) and Team.
-- Additive only: existing rows and every existing check on status = 'active' keep working.

-- Team members can be suspended (access paused, membership kept) as well as removed.
-- app.is_member() and app.has_permission() only accept status = 'active', so a suspended member loses access at once.
alter table app.business_members drop constraint if exists business_members_status_check;
alter table app.business_members add constraint business_members_status_check
  check (status in ('active', 'suspended', 'removed'));

-- Customer list: newest first, and the tag filter.
create index if not exists customers_business_created_idx on app.customers (business_id, created_at desc) where deleted_at is null;
create index if not exists customer_tag_assignments_tag_idx on app.customer_tag_assignments (tag_id);
-- Pending invitations per business (seat counting).
create index if not exists invitations_pending_idx on app.invitations (business_id, expires_at)
  where accepted_at is null and revoked_at is null;
