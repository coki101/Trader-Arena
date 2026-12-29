# Accounting operations and release gates

This runbook applies and verifies migrations 007, 008 and 009, backfills tracked wallets, and creates data-quality and Solscan evidence reports.

## Credentials

Copy .env.example to .env.local and set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, HELIUS_API_KEY, BIRDEYE_API_KEY, CRON_SECRET, SUPABASE_DB_URL, and TRADER_ARENA_BASE_URL. `SOLSCAN_API_KEY` is optional and is only needed for automated Solscan comparison. Keep the service-role key and Postgres URL server-side; never commit .env.local.

SUPABASE_DB_URL is the Supabase Postgres direct connection string from the project database settings; do not use a transaction pooler URL for schema migrations. TRADER_ARENA_BASE_URL must point to a running/deployed version that contains this PR's normalization-aware sync-wallet worker, with the /api/jobs/sync endpoint and CRON_SECRET active. Do not run the full replay against an older deployment: it will not populate migration 009 normalization outcomes.

## Apply and verify migrations

Run `npm run db:push`. This runs Supabase CLI v3 against the explicit SUPABASE_DB_URL, applies all pending repository migrations (not only 007/008), then runs supabase/verification/accounting-readiness.sql with psql. Review the target URL before applying to production.

Run `npm run db:verify` to verify without applying migrations. The SQL checks migration history versions 202612290007, 202612290008 and 202612290009, expected tables/columns, the four-argument RPC, row-level security and role privileges.

Run `npm run accounting:verify` for service-role API probes and a no-op call of the new RPC using a random wallet UUID and empty arrays.

Requires Node.js 22+, network access, and PostgreSQL psql on PATH.

## Backfill wallets

Preview jobs first: `npm run accounting:backfill -- --dry-run`.

Run incremental refresh plus accounting rebuild: `npm run accounting:backfill`.

After applying migration 009 and deploying the code from this PR, run full historical Helius replay once: `npm run accounting:full-backfill`. This is required because pre-existing transactions are marked pending until the parser reprocesses their full history. Full mode is explicit, refuses to run while active jobs exist, resets wallet cursors and re-fetches history; it does not delete existing transaction or swap rows. This can consume provider quota and take a long time. Do not start it without reviewing the target project and Helius limits.

The CLI queues one wallet job per tracked wallet and calls the existing authenticated worker until no jobs remain or --max-rounds=N is reached. The worker ingests one Helius history page per request. Failed/pending jobs prevent a success exit and must be investigated before rerunning.

## Data-quality audit and Solscan evidence

Run `npm run accounting:audit`. It writes reports/accounting-audit.json and reports/solscan-reconciliation.csv. Run `npm run accounting:verify-chain -- --limit=50` to compare recent normalized token amounts and network fees against Helius getTransaction raw balance metadata and to recompute FIFO cost basis, net proceeds and realized PnL for recent closed matches. To query Solscan automatically as a second indexer, set `SOLSCAN_API_KEY` and run `npm run accounting:verify-chain -- --with-solscan --limit=50`. It writes reports/chain-reconciliation.json and includes Solscan links for every signature. It counts unsupported swap records, successful transactions not normalized, buys/sells without USD quote or USD fee, open positions without market price, positions with unknown basis, and wallets with missing/incomplete reconciliation.

The CSV and chain report contain Solscan links for normalized buys/sells and FIFO matches. Without `--with-solscan`, the chain audit reads raw Helius transaction balance deltas and fees and leaves Solscan as a manual explorer check. With `--with-solscan`, it calls the Solscan Pro transaction-detail API and compares the same wallet-owned token deltas and network fees against Helius. This still does not independently validate USD execution prices. Compare token mints, raw token amounts, quote transfers, network fees and timestamps against on-chain transaction details. Independently recompute entry cost, exit proceeds and realized PnL on representative trades. Keep any mismatches or parser-unsupported transactions excluded from rankings.

## TypeScript, lint and tests

Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`. GitHub Actions runs those four checks and can be manually dispatched. A failed Actions job with runner_id=0 and no steps is a runner allocation failure and provides no result for TypeScript or ESLint.

## Acceptance

Prompt 03 is not production-verified until migrations 007/008/009 are applied and independently verified; the backfill drains the queue with no failed/pending jobs; the accounting audit has no unacknowledged gaps for rankable wallets; the Solscan evidence has been manually sampled and matched against on-chain amounts/fees; and TypeScript, ESLint, tests and build pass on a run with executed steps.
