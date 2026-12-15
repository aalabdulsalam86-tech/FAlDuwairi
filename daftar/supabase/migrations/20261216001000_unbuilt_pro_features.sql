-- Plans may only list features that exist in the product. Custom per-member permissions and the extended
-- activity log are not built yet (see docs/ROADMAP.md); remove them from Pro until they are.
update app.plans set features = array_remove(features, 'custom_permissions') where id in ('pro');
update app.plans set features = array_remove(features, 'extended_audit') where id in ('pro');
