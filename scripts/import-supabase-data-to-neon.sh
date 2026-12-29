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

echo "Checking that the Neon target schema has no existing application data..."
existing="$(psql "$DATABASE_URL_UNPOOLED" -X -A -t -v ON_ERROR_STOP=1 \
  -c "select (select count(*) from public.profiles) + (select count(*) from public.tracked_wallets)")"
if [[ "${existing//[[:space:]]/}" != "0" ]]; then
  echo "Refusing to import over existing Neon profiles or tracked wallets." >&2
  echo "Take a backup and use a reviewed reconciliation plan instead." >&2
  exit 1
fi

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
