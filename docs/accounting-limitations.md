# Accounting limitations and release gates

1. **Parser output precision:** core accounting is base-10 decimal, but if the upstream Blixtrade parser has already converted a raw on-chain quantity to a JavaScript number before returning it, lost precision cannot be restored. Raw integer balance-delta ingestion should replace that boundary before claiming full chain-unit precision.
2. **Multi-leg swaps:** migration 008 supports per-signature legs and the FIFO replay can process multiple legs, but the currently integrated parser still emits a single dominant leg. Token-to-token and ambiguous swap records are excluded from FIFO and make the accounting reconciliation incomplete.
3. **Cross-wallet transfers:** external deposits have unknown basis. Basis transfer across linked wallets is not implemented, so those wallets are withheld from fully reconciled rankings.
4. **Historical marks:** SOL/USD trade valuation uses Birdeye's minute midpoint, not an execution-level tick.
5. **Current marks:** DEX Screener pool prices are indicative, not executable liquidation quotes. Thin liquidity, manipulation, stale pools and tokens without a qualifying pool can distort or prevent valuation.
6. **Returns:** realized ROI is realized PnL divided by known cost basis sold. It is not money-weighted or time-weighted portfolio return and does not adjust for deposits/withdrawals.
7. **Drawdown:** maximum drawdown is calculated from cumulative realized-PnL events, not mark-to-market portfolio equity.
8. **Snapshots:** one snapshot per UTC day is updated by the latest successful rebuild of that day. It is not continuous equity and is not guaranteed to be an end-of-day close.
9. **Protocol coverage:** Pump.fun, PumpSwap, Raydium and Jupiter require verified real transaction fixtures and live data validation. The current implementation does not claim complete protocol coverage.
10. **Parser coverage:** migration 009 stores a normalization outcome for every fetched transaction. Successful transactions that remain pending, unparsed, invalid or parser-error block reputation eligibility until reviewed; after applying migration 009, a complete historical backfill is required to populate this status for legacy rows.
11. **Deployment verification:** migrations 007, 008 and 009 must be applied on the Supabase project and Helius/Birdeye/DexScreener workflows tested with configured credentials. GitHub Actions and a live database run are separate acceptance checks; code committed to main does not prove those external checks passed.
