# Accounting limitations

1. FIFO uses JavaScript number arithmetic. Use exact decimal arithmetic before tax-grade, institutional or high-value balance reporting.
2. Current parser stores one normalized event per wallet/signature; complex multi-leg swaps and token-to-token swaps are not decomposed into all token legs.
3. External transfer basis is unknown unless a future cross-wallet provenance system establishes it.
4. Historical SOL/USD marks use Birdeye minute midpoint rather than exact execution tick.
5. DEX Screener spot marks are pool indications, not guaranteed executable prices. Thin liquidity, manipulation, stale pools and no-pool tokens can distort or prevent valuation.
6. Realized ROI excludes external capital-flow adjustment and should not be compared as a money-weighted or time-weighted portfolio return.
7. Current drawdown is based on realized PnL events, not complete mark-to-market equity.
8. Historical snapshots are daily upserts updated by the latest successful accounting rebuild of each UTC day, not end-of-day close prices.
9. Program-specific parser coverage for Pump.fun, PumpSwap, Raydium and Jupiter requires real transaction fixtures and live verification; no protocol-level completeness claim is made.

10. A daily snapshot is a once-per-UTC-day latest successful sample, not a time-weighted or end-of-day valuation.
