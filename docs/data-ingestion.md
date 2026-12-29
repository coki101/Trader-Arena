# Data ingestion

## Current wallet history flow

1. A verified user submits a base58 Solana address to POST /api/wallets/track.
2. The API registers/loads the global tracked wallet and adds it to the user's watchlist in Neon.
3. A wallet_sync job is inserted unless an active job already exists.
4. The scheduled GET /api/jobs/sync route authenticates with CRON_SECRET and atomically claims work using the Neon SQL function claim_wallet_sync_jobs.
5. fetchWalletHistory calls Helius getTransactionsForAddress with full transaction details, ascending order, a bounded page size, successful and failed status, and token-account balance-change filters. Further pages use Helius paginationToken.
6. Raw history is persisted by (wallet_id, signature). Normalized parser results are persisted by (wallet_id, signature, leg_index).
7. FIFO positions, metrics and reputation snapshots are rebuilt from persisted, ordered buys, sells and external transfers. Accounting reads are paged in 1,000-row slices with a 50,000-event replay ceiling; reaching the ceiling suppresses reliable reputation eligibility and marks accounting history incomplete. Open positions are valued through the DEX Screener Solana token endpoint where a qualifying liquid pool is available. The daily portfolio snapshot and reconciliation record are persisted.
8. The next cursor is stored only after page persistence; the job returns to the queue when Helius supplies a pagination token.

## Queue guarantees

The Neon baseline migration (db/migrations/0001_neon_baseline.sql):
- enforces one active wallet-sync/refresh job per wallet
- claims jobs in a transaction using FOR UPDATE SKIP LOCKED
- increments attempts at claim time
- recovers processing jobs whose worker lease is older than 15 minutes
- keeps the claim and atomic accounting functions server-side; the application does not expose a database API to browsers

A worker invocation processes one bounded page. The Vercel cron schedule is five minutes. Large historical wallets may need multiple invocations to backfill.

## Incremental refresh

After a completed backfill, wallet refresh uses Helius newest-first pagination and stops once the previously stored latest signature is found. If the marker is not in the current page, the refresh cursor is persisted and the same job continues on a later cron invocation. The original latest signature is advanced only after the refresh range is fully traversed. The refresh path is idempotent and rebuilds FIFO only after the full refresh window is persisted.

## Idempotency and recovery

- Raw transaction uniqueness: (wallet_id, signature).
- Normalized swap/activity uniqueness: (wallet_id, signature, leg_index).
- A retried page upserts the same records rather than duplicating trades.
- Accounting replay de-duplicates the same signature/leg/mint/kind combination.
- Jobs record attempts, status, timestamps, progress and last error.
- Processing jobs are recoverable after the lease threshold.

## Normalization

Every fetched transaction records a normalization status:
- normalized
- failed
- unparsed
- parser_error
- unsupported_type
- invalid_data
- pending (legacy rows awaiting the first re-index)

The normalization reason, check timestamp and pinned parser version are stored in transactions. Successful transactions that remain pending, unparsed or invalid prevent accounting completeness and reputation eligibility.

The current parser uses pre/post token balance deltas and native SOL balance movements. It classifies:
- buy: token received against SOL/stablecoin outflow.
- sell: token sent against SOL/stablecoin inflow.
- swap: token-for-token or ambiguous swap.
- transfer_in / transfer_out: token movement without a defensible trade quote.

Only buy and sell rows enter FIFO accounting. Transfers and token-to-token swaps are retained in activity but do not become purchases or sales. The Neon schema supports multiple normalized legs per transaction, but the currently integrated Blixtrade parser still emits a single dominant leg. Token-token/multi-hop swaps therefore remain unsupported by FIFO and trigger incomplete accounting/reputation gating.

## Pricing

- Stablecoin-quoted activity uses the quote amount as USD value.
- SOL-quoted activity requires a historical SOL/USD mark from Birdeye.
- Network fee cost is derived from Helius meta.fee lamports, converted to SOL and valued using the historical SOL mark. If a non-zero fee cannot be priced, fee_usd remains null.
- Birdeye marks use the midpoint of the minute bucket. This is an approximation, not an execution tick.
- Current marks use DEX Screener pool prices. They are indicative marks, not executable liquidation prices.
- Missing marks remain null; an old trade is never valued using a current spot price.

## Cursor and coverage fields

Tracked wallets persist sync status, transaction count, history completeness, cursors, last sync time and last error. Accounting reconciliation separately records replay version, number of supported events, unsupported swaps, unparsed transactions, unmatched sales/withdrawals, unknown-basis sales, missing prices and status.

## Known limitations

- The first backfill is limited by Helius' supported historical query and returned balance-change activity; it is not a claim that every wallet action is represented.
- The parser may simplify multi-token or multi-hop swaps to a dominant token pair. Those events remain visible as unsupported activity and block completeness.
- The exact precision of upstream parser outputs cannot be recovered if the parser has already converted raw chain values to JavaScript numbers before returning them.
- Cross-wallet transfer attribution and basis carryover are not yet implemented.
- Birdeye minute marks and DEX Screener pool marks are approximations with provider-specific coverage.
- Webhook ingestion and streaming subscriptions are not part of this phase.
