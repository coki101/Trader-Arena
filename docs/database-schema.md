# Database schema

Neon PostgreSQL is the only persistence layer. The initial Neon baseline is `db/migrations/0001_neon_baseline.sql`; subsequent versioned changes, including `0002_accounting_replay_index.sql`, are applied in order.

Apply it with npm run db:push. Applied versions are tracked in public.schema_migrations.

## Core identity and tracking

- profiles: one Trader Arena profile per account; created on first successful SIWS login.
- connected_wallets: wallet addresses linked to a profile after cryptographic signature verification.
- wallet_auth_challenges: exact SIWS message, nonce, expiry and consumed timestamp for replay protection.
- wallet_sessions: opaque session-token hash, wallet address, profile and expiry. Raw tokens are only held in HttpOnly cookies.
- tracked_wallets: global public address registry, creator/label, indexing cursor, status, last sync, cumulative transaction count and history completeness.
- wallet_claims: future explicit wallet-ownership claim table; public address tracking does not imply ownership.
- watchlists: profile-to-tracked-wallet many-to-many relation.

## Chain history and accounting

- transactions: raw indexed transaction envelope and normalization outcome. Unique key (wallet_id, signature).
- swaps: parser-normalized trade or transfer record, identified by (wallet_id, signature, leg_index). Kind is buy, sell, swap, transfer_in or transfer_out. A composite wallet/time/signature/leg index supports bounded FIFO replay.
- trading_positions: current aggregate position per wallet/mint, known cost basis, unknown basis and market valuation.
- portfolio_snapshots: daily portfolio valuation, realized/unrealized PnL and unpriced-position counts.
- token_metadata: cached token identity and source.
- token_prices: source-attributed historical USD marks for a mint and observation time.
- position_lots: remaining FIFO acquisition lots. A null unit cost is deliberately unknown basis.
- realized_trade_matches: persisted FIFO sale allocations, fees, realized PnL and holding duration.
- accounting_reconciliation: replay version, counts, warnings and reconciliation status.
- trader_metrics: current computed metrics and score version per wallet.
- reputation_snapshots: append-only scored metric snapshots.

Amounts use high-precision numeric columns rather than floating-point SQL types. Application calculations use a base-10 BigInt decimal module.

## Product and social graph

- alpha_calls / alpha_call_results: immutable published LONG/SHORT entry details plus one resolved directional outcome.
- trader_battles / battle_participants / battle_results: time-boxed competition records, verified wallet entries and result slots.
- follows: profile-to-profile follow graph.
- activity_feed: public activity events.
- notifications: private recipient notifications.
- comments: typed target comments.
- reactions: unique profile/target/reaction pairs.

## Operations and audit

- ingestion_jobs: retryable jobs with status, attempts, progress and last error.
- provider_sync_cursors: provider-specific cursor records.
- audit_logs: server-side audit records.
- schema_migrations: applied Neon SQL migration ledger.

## Keys and constraints

- UUID primary keys are generated with gen_random_uuid().
- profiles.id is independent of any external identity provider.
- Wallet-related records reference tracked_wallets and cascade on wallet deletion.
- Every transaction is unique by wallet/signature; every normalized swap leg is unique by wallet/signature/leg index.
- Handles are unique; watchlists are unique per user/wallet.
- Battle entries and Alpha Call result rows have uniqueness constraints.
- Times are stored as timestamptz in UTC.
- Wallet addresses and token mint values are checked against a base58-looking length and alphabet pattern. This is format validation, not full on-curve validation.

## Access model

Neon is used through a server-side connection pool. The application does not create public browser database credentials, use a browser Data API or rely on Supabase roles/policies. Next.js route handlers enforce public visibility and user ownership through explicit SQL conditions. Do not expose DATABASE_URL or DATABASE_URL_UNPOOLED to the browser.

## Migration operation

- DATABASE_URL is the pooled runtime connection.
- DATABASE_URL_UNPOOLED is the direct connection for migrations and data export/import.
- npm run db:push applies pending files in db/migrations/ transactionally and records them in schema_migrations.
- npm run db:verify checks required schema objects and migration status.
- To migrate an existing public database, first apply the Neon baseline, then use scripts/import-supabase-data-to-neon.sh as described in development-setup.md.

The one-time import transfers only the old database's public schema data. It does not import Supabase Auth users, storage, edge functions, system schemas or RLS policies. Profiles and connected-wallet associations are preserved; the new SIWS system establishes new Neon-backed sessions.
