-- Row counts of every app and auth table, money totals per business and a hash of the user accounts.
-- Run it on the source and on the restored database (psql "$URL" -f scripts/db-fingerprint.sql) and diff the output.
\pset format unaligned
\pset tuples_only on
select 'rows ' || table_schema || '.' || table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
from information_schema.tables where table_schema in ('app','auth') and table_type = 'BASE TABLE' order by 1;
select 'money ' || business_id || ' ' || count(*) || ' ' || sum(total_minor) || ' ' || sum(paid_minor) || ' ' || sum(outstanding_minor) || ' ' || coalesce(sum(contribution_minor),0) from app.orders group by business_id order by business_id;
select 'payments ' || business_id || ' ' || count(*) || ' ' || sum(amount_minor) from app.payments group by business_id order by business_id;
select 'users ' || count(*) || ' ' || md5(string_agg(id::text || email || coalesce(encrypted_password,''), ',' order by id)) from auth.users;
