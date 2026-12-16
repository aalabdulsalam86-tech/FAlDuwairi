-- Security review 2026-12-16 (docs/SECURITY_REVIEW.md, finding SR-01).
--
-- The row policies on profiles, businesses and business_members decide WHICH rows app_user may change, but
-- app_user had UPDATE/INSERT on every column. Any signed-in session (all of them run as app_user) could
-- therefore, given a single SQL-level mistake in a service, make itself a platform admin
-- (profiles.is_platform_admin), move a business to another owner's subscription (businesses.owner_id), flag a
-- real business as demo to lift plan limits (businesses.is_demo), or grant itself permissions
-- (business_members.extra_permissions). Column privileges now limit app_user to the columns the services write;
-- everything else is changed only by trusted server code (withSystem) or SECURITY DEFINER functions.

-- Profiles: created on first sign-in, then name, language, theme and the last business used.
revoke insert, update, delete on app.profiles from app_user;
grant insert (id, email, full_name, locale, theme) on app.profiles to app_user;
grant update (full_name, locale, theme, last_business_id) on app.profiles to app_user;

-- Businesses: created only by app.create_business(); owners edit the profile fields and can soft delete.
-- status can only be changed while the business is active (the update policy needs business.manage, which a
-- suspended business does not grant), so an owner cannot lift a suspension.
revoke insert, update, delete on app.businesses from app_user;
grant update (name, slug, category, sales_channels, phone, instagram, address, order_prefix, logo_path,
  onboarding_completed_at, deleted_at, status, suspended_reason) on app.businesses to app_user;

-- Memberships: created by app.create_business() and by invitation acceptance (trusted code). Team managers
-- change a member's role and status only; custom permissions are not editable through app_user.
revoke insert, update, delete on app.business_members from app_user;
grant update (role, status) on app.business_members to app_user;
