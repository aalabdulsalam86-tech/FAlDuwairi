# Backup and restore

## What must be backed up

| Data | Where | Backup |
|---|---|---|
| All business data | Supabase Postgres (schema `app`) | Supabase daily backups; PITR on paid add-on |
| Auth users | Supabase Postgres (schema `auth`) | same as above |
| Uploaded files (logos, product photos, attachments) | Supabase Storage bucket `daftar-private` | not covered by database backups: copy separately |
| Configuration | Vercel env vars, Supabase settings | keep an encrypted copy in a password manager |

Supabase Pro includes daily backups kept 7 days. Point-in-time recovery (PITR) is a paid add-on and is recommended
once paying customers rely on Daftar.

## Independent logical backup (recommended weekly, plus before each risky migration)

```bash
# Uses the direct (session) connection string, not the transaction pooler
pg_dump "$PROD_DATABASE_URL" --schema=app --schema=auth --format=custom --no-owner \
  --file "daftar-$(date +%F).dump"
```

Encrypt the file (for example `age` or `gpg`) and store it outside the Supabase account (a separate cloud bucket
with object lock). Keep at least 4 weekly and 3 monthly copies.

Storage objects: `npx supabase storage cp -r ss:///daftar-private ./storage-backup --experimental` or the S3-compatible
endpoint with any S3 sync tool.

## Restore drill (do this before launch and every quarter)

Use `pg_dump`/`pg_restore`/`psql` of at least the server's major version (Supabase runs Postgres 17). Locally, run
them inside the database container (`docker exec supabase_db_daftar ...`).

1. Fingerprint the source: `psql "$SOURCE_DATABASE_URL" -f scripts/db-fingerprint.sql > before.txt`.
2. Take the dump as in "Independent logical backup" above. Keep it outside the database host: a local
   `supabase db reset` recreates the database container and deletes files stored inside it.
3. Prepare an empty database with the schema: a scratch Supabase project with `npx supabase db push`, or locally
   `npm run db:reset`.
4. Load the data: `scripts/restore-data.sh "$SCRATCH_DATABASE_URL" daftar-YYYY-MM-DD.dump`. In one transaction, it:
   - sets `session_replication_role = replica`, so foreign-key and append-only triggers stay off during the load
     (this works with the normal `postgres` role; `--disable-triggers` needs a superuser, which Supabase does not
     give);
   - empties the rows the migrations seeded in `app` (plans, roles, permissions, feature flags), so the backup's
     copies replace them;
   - loads all `app` and `auth` data except `auth.schema_migrations`, which the auth server writes itself.

   Restoring `app` without `auth` leaves every account unable to sign in.
5. Fingerprint the restored database and `diff before.txt after.txt`: it must print nothing.
6. Run `npm run test:db` against it (only on a scratch or local database), then sign in as a known user and open a
   few orders.
7. Restore storage files separately (see above): `storage.objects` lives in the `storage` schema, which these
   dumps do not include, and re-uploading the files recreates it.
8. Record the time taken: this is the real recovery time objective.

### Drill log

| Date | Where | Data | Result | Time |
|---|---|---|---|---|
| 2026-12-16 | Local stack (Postgres 17) | Demo business: 250 orders, 321 payments, 62 customers, 1 user; 510 KB dump | The procedure in the previous version of this file failed: `--disable-triggers` refused (not a superuser), seeded `app` rows clashed, and accounts were not restored. With the procedure above, the fingerprint was identical, `npm run test:db` passed (28 tests), and the demo owner signed in with their old password and saw the same figures. Storage files were not part of the drill (the bucket was empty). | Schema rebuild about 1 minute; data load 1 second |

## Restoring a single business

Never restore a whole database to fix one tenant. Restore the dump into a scratch database, export the business's
rows with `COPY (select ... where business_id = '<id>')`, review them, and re-insert in a transaction with
`set local app.allow_purge = 'on'` only if rows must be replaced. Log the operation in `audit_logs`.

## Data retention

- Expired or cancelled subscriptions never delete data; the business becomes read-only.
- Account deletion: the business is soft-deleted immediately (no access) and purged after 30 days; backups age out
  within the backup retention period.
- Demo businesses are deleted with their owner or on reset.
