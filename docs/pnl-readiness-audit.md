> Historical audit snapshot from 2026-12-29, written before the Neon refactor. The Supabase references below describe the then-current architecture and are not the current runtime design. See docs/architecture.md and docs/database-schema.md for the current Neon implementation.\n\n# PnL readiness audit — 2026-12-29

## Repository baseline

- Branch: `main`
- Audited HEAD before this phase: `659ffac5cdfac519f01dd61712af07a3d9ef5492`
- Application: Next.js App Router, TypeScript, Supabase PostgreSQL, Helius history, Blixtrade first-pass parser.
- Existing accounting implementation: `src/modules/accounting/fifo.ts`.
- Existing tests: `tests/fifo.test.ts`, address and Helius tests.
- Existing data tables: `transactions`, `swaps`, `trading_positions`, `position_lots`, `trader_metrics`, `portfolio_snapshots`, `token_metadata`, `token_prices`, `reputation_snapshots`.

## Readiness findings

| Requirement | Source inspection finding |
|---|---|
| Wallet registration | Implemented behind authenticated POST /api/wallets/track |
| Historical retrieval | Helius full transaction history with pagination |
| Incremental refresh | Implemented using newest-first pagination and latest-signature anchor |
| Failed transactions | Persisted for audit; parser skips failed or missing-meta transactions |
| Transaction deduplication | Unique wallet/signature constraints and upserts |
| Swap/transfer distinction | First-pass balance-delta parser; transfer events retained separately |
| Pump.fun / PumpSwap / Raydium / Jupiter | No protocol-specific coverage matrix or live integration test; parser support cannot be certified from static source inspection |
| FIFO | Implemented for buys, sells, transfer-in and transfer-out |
| Current valuation | Missing before this phase; added via DEX Screener public token endpoint |
| Historical portfolio snapshots | Table existed, snapshot generation was missing; daily upsert added |
| Multi-leg/token-to-token swaps | Excluded from FIFO and make accounting incomplete |
| Decimal arithmetic | Current FIFO uses JavaScript number; not suitable for tax-grade or institutional accounting |
| Cross-wallet transfer basis | Not implemented; inbound transfer basis remains unknown |
| Historical SOL/USD | Birdeye historical minute midpoint; requires API key and is approximate |

## Critical data-integrity limitations

1. The parser stores at most one normalized row per wallet/signature because the database unique key is `(wallet_id, signature)`. Multi-mint or multi-leg transaction decomposition is therefore not guaranteed.
2. Current market marks are indicative pool prices, not executable liquidation quotes. DEX Screener may have no suitable pool or liquidity.
3. Historical SOL conversion remains dependent on Birdeye and its configured quota.
4. FIFO amounts are converted to JavaScript numbers. Decimal.js or an equivalent exact decimal implementation remains a prerequisite before claiming accounting-grade precision.
5. The current win rate is based on fully matched, fully priced sell events, not a universal definition of round-trip trade.
6. No configured Supabase project, Helius API key or provider credentials were available to run live end-to-end ingestion in this session.

## Verification boundary

The repository was inspected through GitHub source APIs. No local dependency install, Supabase migration execution, provider credential test, wallet replay against live data, typecheck, lint, Vitest or production build is claimed unless a later CI run reports those results.
