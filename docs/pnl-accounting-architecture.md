# PnL accounting architecture

## Pipeline

1. Helius history ingestion persists transaction envelopes.
2. Blixtrade balance-delta parser emits the current normalized activity record.
3. Normalized buy/sell/transfer rows are persisted by wallet and signature.
4. FIFO replay rebuilds positions and remaining lots deterministically.
5. Unsupported token-to-token swaps, capped history and unknown basis remain explicit warnings.
6. DEX Screener supplies current indicative pool marks for open positions.
7. Position valuations and one daily portfolio snapshot are persisted.
8. Public wallet API exposes persisted metrics, positions and data-quality warnings.

## Existing canonical entities

The project reuses `swaps`, `trading_positions`, `position_lots`, `trader_metrics`, `portfolio_snapshots`, `token_metadata` and `token_prices`. Migration 007 adds valuation provenance and an append-only `accounting_reconciliation` run log. No parallel positions or swaps tables are introduced.

## Determinism and idempotency

Accounting is replayed from ordered persisted normalized events. The same source events and accounting version produce the same FIFO outputs. Position and lot tables are rebuilt from the replay. Daily snapshots upsert by wallet/day, while reconciliation runs are append-only.

## Price-provider boundary

`src/providers/dexscreener.ts` owns the free current-price API contract. Accounting calls a provider-neutral valuation module and stores source and observation time. A future provider can implement the same normalized result shape without changing FIFO.

## Non-goals

This milestone does not add microservices, Redis, Kafka, a second database, or a new paid dependency.
