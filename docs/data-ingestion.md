# Data ingestion

## Current wallet history flow

1. An authenticated user submits a base58 Solana address to POST /api/wallets/track.
2. The API registers/loads the global tracked wallet and adds it to the user's watchlist.
3. A wallet_sync job is inserted unless an active job already exists.
4. The scheduled GET /api/jobs/sync route authenticates with CRON_SECRET and claims a small batch.
5. fetchWalletHistory calls Helius getTransactionsForAddress with:
   - transactionDetails: full
   - sortOrder: asc
   - limit: 1000
   - filters.status: succeeded
   - filters.tokenAccounts: balanceChanged
   - the stored paginationToken for later pages.
6. Raw history is persisted by (wallet_id, signature). Normalized parser results are persisted by the same key.
7. FIFO positions, metrics and the latest reputation snapshot are rebuilt from persisted, ordered trades.
8. The next cursor is stored only after page persistence; the job returns to the queue when Helius supplies a pagination token.

## Idempotency and recovery

- Transaction uniqueness: (wallet_id, signature).
- Normalized swap/activity uniqueness: (wallet_id, signature).
- A retried page upserts the same records rather than duplicating trades.
- Jobs record attempts, status, timestamps, progress and last error.
- A job retries up to five times, then becomes failed and requires operator/user retry.
- Page processing is currently bounded to one Helius page per job execution to avoid unbounded serverless invocations.

## Normalization

The current parser uses pre/post token balance deltas and native SOL balance movements. It classifies:
- buy: token received against SOL/stablecoin outflow.
- sell: token sent against SOL/stablecoin inflow.
- swap: token-for-token or ambiguous swap.
- transfer_in / transfer_out: token movement without a defensible trade quote.

Only buy and sell rows enter FIFO accounting. Transfers and token-to-token swaps are retained as activity but do not become purchases or sales.

## Pricing

- Stablecoin-quoted activity is assigned the quoted USD amount.
- SOL-quoted activity requires a historical SOL/USD mark from Birdeye.
- Network fees are represented separately in SOL and USD. A non-zero fee without a historical SOL/USD mark leaves the fee cost unknown.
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

The initial schema also includes provider_sync_cursors for future provider-specific cursors. In this implementation, Helius pagination state is stored on the tracked wallet row.

## Known limitations

- The Blixtrade parser is a first-pass balance-delta parser and can simplify multi-token or multi-hop swaps to a dominant token pair.
- The first backfill includes transactions returned by the Helius balance-change filter; it is not a claim that every historical wallet action is represented.
- The initial API processes one page per job. Large wallets need repeated cron executions.
- A missing Birdeye key means SOL-based cost/proceeds and non-zero SOL network fees cannot be fully valued in USD. Reputation remains unavailable until coverage passes the configured gate.
- Webhook ingestion, streaming subscriptions and incremental newest-first live monitoring are not part of this first pass.
