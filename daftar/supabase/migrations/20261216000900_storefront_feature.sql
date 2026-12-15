-- The public storefront page (/s/[slug]) is a Business and Pro feature.
update app.plans set features = array_append(features, 'storefront') where id in ('business', 'pro');
