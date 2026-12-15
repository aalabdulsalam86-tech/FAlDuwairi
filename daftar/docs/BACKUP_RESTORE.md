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

1. Create a scratch Supabase project (or run `npm run db:start` locally).
2. Apply migrations: `npx supabase db push` (scratch project) or `npm run db:reset` (local).
3. Restore data: `pg_restore --data-only --disable-triggers --schema=app -d "$SCRATCH_DATABASE_URL" daftar-YYYY-MM-DD.dump`
   (`--disable-triggers` is needed because payments, history and audit tables are append-only).
4. Run `npm run test:db` against the scratch database (`ALLOW_REMOTE_DB_TESTS=true` only for a scratch database).
5. Spot-check: number of businesses, orders and payments matches the source; open a few orders and compare totals.
6. Record the time taken (this is the real recovery time objective).

## Restoring a single business

Never restore a whole database to fix one tenant. Restore the dump into a scratch database, export the business's
rows with `COPY (select ... where business_id = '<id>')`, review them, and re-insert in a transaction with
`set local app.allow_purge = 'on'` only if rows must be replaced. Log the operation in `audit_logs`.

## Data retention

- Expired or cancelled subscriptions never delete data; the business becomes read-only.
- Account deletion: the business is soft-deleted immediately (no access) and purged after 30 days; backups age out
  within the backup retention period.
- Demo businesses are deleted with their owner or on reset.
