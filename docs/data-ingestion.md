# Data ingestion

## Current wallet history flow

1. An authenticated user submits a base58 Solana address to POST /api/wallets/track.
2. The API registers/loads the global tracked wallet and adds it to the user's watchlist.
3. A wallet_sync job is inserted unless an active job already exists.
4. The scheduled GET /api/jobs/sync route authenticates with CRON_SECRET and atomically claims work using the database RPC.
5. fetchWalletHistory calls Helius getTransactionsForAddress with full transaction details, ascending order, a bounded page size, successful status and token-account balance-change filters. Further pages use Helius paginationToken.
6. Raw history is persisted by (wallet_id, signature). Normalized parser results are persisted by the same key.
7. FIFO positions, metrics and reputation snapshots are rebuilt from persisted, ordered buys, sells and external transfers. Accounting reads are paged in 1,000-row slices with a 50,000-event replay ceiling; reaching the ceiling suppresses the reputation score and marks accounting history incomplete. Current open positions are then valued through the free DEX Screener token endpoint where a liquid Solana base-token pool is available. A daily portfolio snapshot and reconciliation record are persisted.
8. The next cursor is stored only after page persistence; the job returns to the queue when Helius supplies a pagination token.

## Queue guarantees

Migration 202612290002_atomic_wallet_sync_jobs.sql:
- enforces one active wallet-sync job per wallet
- claims jobs in a transaction using FOR UPDATE SKIP LOCKED
- increments attempts at claim time
- recovers processing jobs whose worker lease is older than 15 minutes
- restricts execution of the claim function to Supabase service_role

A worker invocation processes one bounded page. The Vercel cron schedule is five minutes. This is appropriate for the first implementation but means large historical wallets may take a long time to backfill.

## Incremental refresh

After a completed backfill, the scheduled worker queues a wallet_refresh job for stale synced wallets. Refresh requests use Helius newest-first pagination and stop once the previously stored latest signature is found. If the marker is not in the current page, the refresh cursor is persisted and the same job continues on a later cron invocation. The original latest signature is advanced only after the refresh range is fully traversed. This avoids losing the anchor when a refresh spans multiple pages.

The refresh path upserts signatures idempotently and rebuilds FIFO accounting only after the full refresh window is persisted. New tracked wallets still use the ascending historical backfill cursor; refresh pagination has a separate cursor and newest-signature marker.

## Idempotency and recovery

- Transaction uniqueness: (wallet_id, signature).
- Normalized swap/activity uniqueness: (wallet_id, signature).
- A retried page upserts the same records rather than duplicating trades.
- Indexed transaction count is recalculated from persisted rows, so retries do not inflate it.
- Jobs record attempts, status, timestamps, progress and last error.
- A job retries up to five times, then becomes failed and requires retry.
- Abandoned processing jobs are recoverable after the lease threshold.

## Normalization

The current parser uses pre/post token balance deltas and native SOL balance movements. It classifies:
- buy: token received against SOL/stablecoin outflow.
- sell: token sent against SOL/stablecoin inflow.
- swap: token-for-token or ambiguous swap.
- transfer_in / transfer_out: token movement without a defensible trade quote.

Only buy and sell rows enter FIFO accounting. Transfers and token-to-token swaps are retained as activity but do not become purchases or sales.

## Pricing

- Stablecoin-quoted activity uses the quote amount as USD value.
- SOL-quoted activity requires a historical SOL/USD mark from Birdeye.
- Network fee cost is represented separately in SOL and USD. A non-zero fee without a historical SOL/USD mark leaves the fee cost unknown.
- The current implementation caches Birdeye marks by one-minute bucket. It requests the midpoint of the bucket. This is a declared approximation, not an exact execution tick.
- Missing marks are retained as null and lower accounting coverage. No current spot price is substituted for an old trade.

## Coverage fields

Each tracked wallet stores:
- sync_cursor
- sync_status
- last_synced_at
- indexed_transactions
- history_complete
- last_error

## Known limitations

- Incremental refresh after the initial backfill is not yet implemented. Synced wallets currently require an explicit requeue or future scheduler extension to detect new activity.
- The Blixtrade parser is a first-pass balance-delta parser and can simplify multi-token or multi-hop swaps to a dominant token pair.
- The first backfill includes transactions returned by Helius' balance-change filter; it is not a claim that every historical wallet action is represented.
- The initial API processes one page per cron invocation. Large wallets need repeated cron executions.
- A missing Birdeye key means SOL-based cost/proceeds and non-zero SOL network fees cannot be fully valued in USD. Reputation remains unavailable until coverage passes the configured gate.\n- Current portfolio valuation uses DEX Screener spot pool marks; it is not an executable liquidation quote and positions without a qualifying pool remain unpriced.
- Webhook ingestion, streaming subscriptions and incremental newest-first live monitoring are not part of this first pass.
