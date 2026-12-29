# Development setup

## Requirements

- Node.js 22 or newer.
- npm.
- A Supabase project with Solana Web3 Auth enabled.
- Helius API key for transaction history.
- Birdeye API key for historical USD pricing used by downstream accounting and Alpha Call resolution.

## Install

```bash
cp .env.example .env.local
npm install
```

Set the variables in `.env.local`. Do not commit this file.

## Environment

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
HELIUS_API_KEY=
BIRDEYE_API_KEY=
CRON_SECRET=
NEXT_PUBLIC_APP_URL=http://localhost:3000
SUPABASE_DB_URL=
TRADER_ARENA_BASE_URL=http://localhost:3000
```

The current implementation uses Supabase JS as its only database access path. A direct `DATABASE_URL` is not required and is not read by the application.

## Database

Apply migrations in lexical order using the Supabase CLI linked to the intended project:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Review each SQL migration before applying it to a production project. Migrations are not automatically executed by `npm run dev`.

## Run

```bash
npm run dev
```

Open http://localhost:3000.

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Background sync

Configure `CRON_SECRET` and deploy the scheduled route described in `vercel.json`. The worker claims Postgres jobs and performs one provider page per invocation. Confirm that the hosting plan supports the configured cron frequency.

## Verification limits

A successful local run requires real Supabase and Helius credentials. Do not treat the health endpoint's environment-variable presence checks as proof that remote services are reachable. Confirm a real wallet history request and inspect the persisted transactions before considering ingestion operational.


## Accounting operations

See [accounting-operations.md](accounting-operations.md) for the migration deployment, wallet backfill, Solscan evidence export, and data-quality verification runbook.
