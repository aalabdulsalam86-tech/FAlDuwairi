-- Security review 2026-12-16 (docs/SECURITY_REVIEW.md, finding SR-11).
-- app.seed_business_defaults() is SECURITY DEFINER without a membership check. Only app.create_business() (itself
-- SECURITY DEFINER, running as the function owner) needs it, so signed-in sessions may no longer call it directly.
revoke execute on function app.seed_business_defaults(uuid) from public;
revoke execute on function app.seed_business_defaults(uuid) from app_user;
