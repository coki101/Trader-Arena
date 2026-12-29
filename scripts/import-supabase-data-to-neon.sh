#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_SOURCE_DB_URL:?Set SUPABASE_SOURCE_DB_URL to the old Supabase direct Postgres connection string}"
: "${DATABASE_URL_UNPOOLED:?Set DATABASE_URL_UNPOOLED to the target Neon direct connection string}"

for command in pg_dump pg_restore psql; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "Missing required PostgreSQL utility: $command" >&2
    exit 1
  }
done

echo "Checking that every Neon public table (except the migration ledger) is empty..."
psql "$DATABASE_URL_UNPOOLED" -X -v ON_ERROR_STOP=1 <<'SQL'
DO $
DECLARE
  target_table record;
  contains_rows boolean;
BEGIN
  FOR target_table IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> 'schema_migrations'
  LOOP
    EXECUTE format(
      'SELECT EXISTS (SELECT 1 FROM %I.%I LIMIT 1)',
      'public',
      target_table.tablename
    ) INTO contains_rows;

    IF contains_rows THEN
      RAISE EXCEPTION
        'Refusing legacy import: public.% is not empty. Back up the target and use a reviewed reconciliation plan.',
        target_table.tablename;
    END IF;
  END LOOP;
END
$;
SQL

dump_file="$(mktemp -t trader-arena-supabase-data.XXXXXX.dump)"
cleanup() {
  rm -f "$dump_file"
}
trap cleanup EXIT

echo "Exporting legacy public-schema data from Supabase..."
pg_dump \
  --format=custom \
  --data-only \
  --no-owner \
  --no-acl \
  --schema=public \
  --exclude-table=public.schema_migrations \
  --file="$dump_file" \
  "$SUPABASE_SOURCE_DB_URL"

echo "Restoring public-schema data into Neon (one transaction)..."
pg_restore \
  --data-only \
  --no-owner \
  --no-acl \
  --exit-on-error \
  --single-transaction \
  --dbname="$DATABASE_URL_UNPOOLED" \
  "$dump_file"

echo "Legacy public data import completed."
echo "Existing transaction normalization fields default to 'pending'; deploy the Neon application and run accounting:full-backfill."
