# Accounting operations and release gates

The accounting scripts run on Neon PostgreSQL. Supabase is not a runtime dependency.

## Credentials

Copy .env.example to .env.local and set:

- DATABASE_URL — Neon pooled runtime connection string.
- DATABASE_URL_UNPOOLED — Neon direct connection string for migrations and backups.
- HELIUS_API_KEY
- BIRDEYE_API_KEY
- CRON_SECRET
- TRADER_ARENA_BASE_URL — running/deployed version with this branch's Neon-backed worker.
- SOLSCAN_API_KEY is optional and only needed for automated Solscan comparison.

Keep both database URLs and provider credentials server-side. Never commit .env.local.

## Apply and verify Neon schema

Run:

    npm run db:push
    npm run db:verify
    npm run accounting:verify

The migration runner reads db/migrations/, applies pending SQL files transactionally, and records them in public.schema_migrations. It checks the accounting tables, wallet-session tables and SQL RPCs. Migration `0002_accounting_replay_index.sql` adds the composite `(wallet_id, block_time, signature, leg_index)` index used by deterministic FIFO replay.

Requires Node.js 22+, network access and psql-compatible PostgreSQL tooling for migration administration.

## Optional import of legacy data

If the former Supabase project already contains Trader Arena user/wallet/accounting data:

1. Back up both source and target.
2. Apply the Neon baseline first.
3. Use the old Supabase direct Postgres connection string as SUPABASE_SOURCE_DB_URL and the Neon direct URL as DATABASE_URL_UNPOOLED.
4. Run bash scripts/import-supabase-data-to-neon.sh.

The import copies only public-schema data and stops if Neon already contains profiles or tracked wallets. It does not migrate Supabase Auth users or sessions. Existing profiles and connected_wallets records are preserved; SIWS creates new wallet sessions. If a wallet is linked to multiple old profiles, login is intentionally blocked until those duplicate links are reconciled.

## Backfill wallets

Preview jobs first:

    npm run accounting:backfill -- --dry-run

Run incremental refresh plus accounting rebuild:

    npm run accounting:backfill

After applying the Neon baseline and deploying the code from this branch, run a complete historical Helius replay once:

    npm run accounting:full-backfill

This populates normalization statuses for legacy transactions; the field is part of the Neon baseline schema. Full mode is explicit, refuses to run while active jobs exist, resets wallet cursors and re-fetches history; it does not delete existing transaction or swap rows. This can consume provider quota. Review the target Neon project and Helius limits before starting.

The CLI queues one wallet job per tracked wallet and calls the authenticated worker until no jobs remain or --max-rounds=N is reached. The worker ingests one Helius history page per request. FIFO rebuild reads at most 50,001 normalized events in one bounded query; histories above the 50,000-event replay cap are marked incomplete and cannot be considered rankable. Failed or pending jobs prevent a success exit and must be investigated before rerunning.

## Data-quality audit and independent chain evidence

Run:

    npm run accounting:audit
    npm run accounting:verify-chain -- --limit=50

The audit writes reports/accounting-audit.json and reports/solscan-reconciliation.csv. It reports unsupported swap records, successful transactions not normalized, buy/sell events without USD quote or USD fee, open positions without market price, positions with unknown basis and wallets with incomplete reconciliation.

To query Solscan automatically as a second indexer, set SOLSCAN_API_KEY and run:

    npm run accounting:verify-chain -- --with-solscan --limit=50

The chain report is written to reports/chain-reconciliation.json. It compares recent normalized token amounts and network fees against Helius transaction balance metadata, optionally compares those values with Solscan Pro transaction detail, and recomputes FIFO cost basis, net proceeds and realized PnL for recent closed matches. This does not independently validate USD execution prices.

The CSV contains Solscan links for manual inspection. Compare token mints, raw token amounts, quote transfers, network fees and timestamps. Keep mismatches, parser-unsupported transactions and unpriced operations excluded from rankings.

## TypeScript, lint and tests

Run:

    npm run typecheck
    npm run lint
    npm test
    npm run build

A GitHub Actions run with runner_id=0 and no job steps is a runner allocation failure and provides no result for TypeScript, ESLint, tests or build.

## Acceptance

Prompt 03 is not production-verified until the Neon migration is applied and verified; the legacy data import is complete (when applicable); the backfill drains the queue with no failed/pending jobs; the accounting audit has no unacknowledged gaps for rankable wallets; the Helius/Solscan evidence has been sampled and reconciled; and TypeScript, ESLint, tests and build pass on a run with executed steps.
