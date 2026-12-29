# Database schema

Supabase PostgreSQL is the only persistence layer. The initial migration is:

- supabase/migrations/202612290001_initial_schema.sql

## Core identity and tracking

- profiles: one row per auth.users identity; public handle and display metadata. Created by an auth.users trigger.
- connected_wallets: wallet addresses cryptographically authenticated by the user through Supabase Web3 Auth. Unique by user and address.
- tracked_wallets: global public address registry, creator/label, indexing cursor, status, last sync, cumulative transaction count and history completeness.
- wallet_claims: future explicit wallet-ownership claim table; public address tracking does not imply ownership.
- watchlists: user-to-tracked-wallet many-to-many relation.

## Chain history and accounting

- transactions: raw indexed transaction envelope. Unique key (wallet_id, signature).
- swaps: parser-normalized trade or transfer record. Unique key (wallet_id, signature). Kind is constrained to buy, sell, swap, transfer_in or transfer_out.
- trading_positions: current aggregate position per wallet/mint, known cost basis and unknown basis quantity.
- portfolio_snapshots: timestamped portfolio valuation/equity points, valuation completeness and unpriced-position counts. The table exists for later mark-to-market, historical equity and battle-boundary scoring; snapshot generation is not yet implemented.
- token_metadata: cached token identity (symbol, name, decimals and logo URI) with source and update timestamp.
- token_prices: source-attributed historical USD marks for a mint and observation time. Birdeye lookup currently runs through a request cache; durable price persistence is not yet wired.
- position_lots: remaining FIFO acquisition lots. A null unit cost is a deliberately unknown cost basis.
- trader_metrics: current computed metrics and score version per wallet, including unmatched transfer-out quantity.
- reputation_snapshots: append-only scored metric snapshots.

Amounts use high-precision numeric columns rather than floating-point SQL types. App calculations use JavaScript numbers at the current stage; this should move to a decimal library before larger balances or precision-sensitive accounting are exposed to institutional users.

## Product and social graph

- alpha_calls / alpha_call_results: immutable published LONG/SHORT entry details plus one resolved directional outcome.
- trader_battles / battle_participants / battle_results: time-boxed competition records, verified wallet entries and result slots. Result calculation is intentionally not exposed yet because boundary snapshots are not yet present.
- follows: user-to-user follow graph.
- activity_feed: public activity events.
- notifications: private recipient notifications.
- comments: typed target comments.
- reactions: unique user/target/reaction pairs.

## Operations and audit

- ingestion_jobs: retryable jobs with status, attempts, progress and last error.
- provider_sync_cursors: future provider-specific cursor records.
- audit_logs: service-side audit records.

## Keys and constraints

- UUID primary keys are generated with pgcrypto gen_random_uuid().
- Profiles reference auth.users.
- Wallet-related records reference tracked_wallets and cascade on wallet deletion.
- Every transaction and normalized swap is unique by wallet and signature, making page replays upsert-safe.
- Handles are unique; watchlists are unique per user/wallet.
- Battle entries and Alpha Call result rows have uniqueness constraints.
- Times are stored as timestamptz in UTC.
- Wallet addresses and token mint values are checked against a base58-looking length and alphabet pattern. This is format validation, not full on-curve validation.

## RLS model

RLS is enabled on every table in the initial migration.

- Public read: profiles, public tracked wallets, public indexed transactions/swaps/positions/portfolio snapshots/metrics/reputation snapshots, token metadata/prices, Alpha Calls/results, battles/participants/results, follows, activity feed, comments and reactions.
- Owner scoped: connected wallets, watchlists, notifications, own profile writes, own follows, own comments and own reactions.
- Server-only: ingestion_jobs, provider_sync_cursors and audit_logs have no client policies.
- The API uses the Supabase service role only on the server after validating a user's bearer token where user context is required.

The service role bypasses RLS. Every route using it must perform explicit authorization checks. Never expose the service-role key to the browser.

## Migration operation

Apply migrations in filename order using the Supabase SQL editor or Supabase CLI. Migration 008 widens monetary scales, adds per-leg normalized swap identity and the realized FIFO match table, and replaces the aggregate-only accounting RPC with an atomic positions/lots/matches rebuild. The migration has not been executed against a live Supabase project in this implementation session. Confirm the resulting policies and foreign-key relationships in a staging project before production.


## Portfolio and accounting additions (migrations 007–008)

- `trading_positions`: current price, provider source, observed timestamp and unrealized PnL.
- `portfolio_snapshots.snapshot_day`: UTC daily key used for idempotent daily snapshot upserts.
- `accounting_reconciliation`: append-only server-only accounting replay status, version, event counts and warnings.
- `realized_trade_matches`: persisted known-basis FIFO sale allocations, fees, PnL and holding duration.
- `swaps.leg_index` and `position_lots.source_leg_index`: stable source identity per normalized transaction leg.
- `replace_wallet_accounting`: service-role-only RPC that atomically rebuilds positions, open lots and closed-match rows.


## Transaction normalization audit (migration 009)

`transactions.normalization_status` records the result for every indexed transaction: `pending`, `normalized`, `failed`, `unparsed`, `parser_error`, `unsupported_type` or `invalid_data`. The reason, check timestamp and pinned parser version are stored alongside it.

`accounting_reconciliation.unparsed_transaction_count` and `trader_metrics.unparsed_transactions_count` capture successful transactions that were not normalized. Any non-zero value prevents reputation eligibility until the gap is resolved. Existing rows are initially `pending`; apply migration 009 and run a complete wallet history replay before using rankings.
