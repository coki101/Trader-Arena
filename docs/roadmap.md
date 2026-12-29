# Roadmap

## Current implementation slice

- Next.js App Router foundation, TypeScript, lint/test/build scripts and CI workflow.
- Solana Kit Wallet Standard connection and Supabase Web3 signed-message authentication pattern.
- Public wallet registration, authenticated watchlists and wallet detail API.
- Helius getTransactionsForAddress history provider with paginated cursor.
- Pinned Blixtrade wallet balance-delta parser for simple swaps and transfers.
- Birdeye minute-bucket historical token and SOL pricing.
- Postgres schema for accounts, chain data, FIFO lots, reputation, Alpha Calls, Battles and social primitives.
- FIFO accounting that retains unknown cost basis and unmatched sale amounts.
- Versioned reputation calculation with sample and coverage gates.
- Dashboard, watchlist, leaderboard, wallet profile, Alpha Calls and Battles UI.
- Alpha Call expiry resolution worker.

## Phase 1 — Reliable wallet indexing

Implemented in the current slice:
- Atomic job claiming with Postgres row locks and one active job per wallet.
- Stale-processing lease recovery for backfill and refresh jobs.
- Initial historical backfill plus newest-first incremental refresh to the stored signature marker.
- Separate backfill and refresh pagination cursors.
- Idempotent transaction/swap persistence and persisted-row transaction counts.

Still required:
- Validate all backfill and refresh paths against live Helius wallet histories.
- Add parser fixtures from Pump.fun, PumpSwap, Raydium and Jupiter transactions.
- Add data-quality reports, rate-limit budgets and manual retry controls.
- Add worker throughput monitoring and fair scheduling beyond the current first-five due-wallet scan.

## Phase 2 — Accounting correctness

- Add multi-leg swap decomposition and token-to-token basis transfer.
- Add decimal arithmetic and raw integer amounts.
- Add mark-to-market and historical portfolio equity snapshots.
- Support linked wallets without double-counting transfers.
- Validate FIFO results against an independent accounting fixture corpus.
- Add price provenance and freshness indicators.

## Phase 3 — Reputation and discovery

- Backtest weights/thresholds against a diverse wallet population.
- Add confidence calibration, risk-adjusted and time-window returns.
- Add token/developer discovery as an optional Pump.fun provider.
- Add public trader search, filters and ranking history.
- Add wallet claim verification and explicit linked-wallet portfolios.

## Phase 4 — Social product

- Add follow/unfollow APIs and activity feed.
- Add notifications and comments/reactions.
- Add immutable call edit rules, price-source policy and dispute handling.
- Add battle boundary snapshots, comparable starting equity and automatic results.

## Phase 5 — Production readiness

- Rate limits, idempotency keys, abuse prevention and audit logs.
- Monitoring, tracing, provider usage budgets and alerting.
- Load tests, e2e wallet authentication and provider integration tests.
- Account deletion, data retention and privacy operations.
- Production backup/restore and incident runbooks.
- Independent security and accounting review.

Do not expand to Hyperliquid until Solana wallet data, pricing coverage and accounting correctness are stable.
