# Development setup

## Requirements

- Node.js 22 or newer.
- npm.
- A Neon PostgreSQL project.
- Helius API key for Solana transaction history.
- Birdeye API key for historical USD pricing used by accounting and Alpha Call resolution.
- Optional Solscan Pro API key for independent transaction comparison.
- PostgreSQL client tools (psql, pg_dump, pg_restore) for schema changes and one-time data import.

## Install

    cp .env.example .env.local
    npm install

Set the variables in .env.local; do not commit this file.

## Environment

    DATABASE_URL=postgresql://...-pooler.../trader_arena?sslmode=require
    DATABASE_URL_UNPOOLED=postgresql://.../trader_arena?sslmode=require
    HELIUS_API_KEY=
    BIRDEYE_API_KEY=
    SOLSCAN_API_KEY=
    CRON_SECRET=
    NEXT_PUBLIC_APP_URL=http://localhost:3000

Use the pooled Neon hostname (-pooler) for the running Next.js application. Use the direct/unpooled URL for schema migrations, pg_dump and pg_restore. Neither database URL may have the NEXT_PUBLIC_ prefix or be shipped to browser code.

The app uses @neondatabase/serverless from server-only modules. The browser never connects directly to Neon.

## Create and migrate the database

1. Create a Neon project and database.
2. Copy the pooled and direct connection strings from Neon Console.
3. Put them in DATABASE_URL and DATABASE_URL_UNPOOLED.
4. Run:

    npm run db:push
    npm run db:verify

The migration runner applies files in db/migrations/ in lexical order and stores applied versions in public.schema_migrations. It takes a Postgres advisory lock and executes each migration transactionally.

## Import existing data from the previous database (optional)

If Trader Arena already has production data in the old Supabase Postgres project, use its direct Postgres connection string only as a temporary source:

    SUPABASE_SOURCE_DB_URL='postgresql://...old-project...'     DATABASE_URL_UNPOOLED='postgresql://...neon-direct...'     bash scripts/import-supabase-data-to-neon.sh

The script exports and restores data from the old public schema only. It does not import Supabase Auth users, Supabase storage, edge functions, RLS policies or Supabase-specific system schemas. The new SIWS flow authenticates wallets using the imported connected_wallets records and creates new Neon-backed sessions.

The Neon target must already have the baseline schema and must not contain application profiles or tracked wallets. The import intentionally stops rather than overwriting existing Neon application data. Back up both databases first. If one address is linked to multiple legacy profiles, the import preserves those associations but the new login rejects that ambiguous address until the duplicate account links are manually reconciled.

After import, deploy the Neon-backed application and run a complete wallet replay once to populate the transaction-normalization fields added by the new schema.

## Run

    npm run dev

Open http://localhost:3000.

## Checks

    npm run typecheck
    npm run lint
    npm test
    npm run build

## Background sync

Configure CRON_SECRET and deploy the scheduled route described in vercel.json. The worker claims rows from Neon using claim_wallet_sync_jobs and processes one Helius history page per invocation. Confirm that the hosting plan supports the configured cron frequency.

## Verification limits

The health endpoint reports the presence of configuration values, not successful remote connectivity. Confirm a real Neon query, SIWS sign-in, Helius history request and persisted transaction rows before considering the deployment operational.
