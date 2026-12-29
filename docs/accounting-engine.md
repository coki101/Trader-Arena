# Accounting engine

## Canonical implementation

The canonical accounting engine is `src/modules/accounting/fifo.ts`. It replays persisted normalized wallet events in timestamp/signature/leg order. It is the only production FIFO engine. The Blixtrade tracker supplies the first-pass transaction parser; its separate PnL implementation is not run in production.

## Decimal model

Core quantities, cost basis, proceeds, fees, open-lot balances and realized PnL use base-10 decimal arithmetic implemented in `src/lib/decimal.ts` with `BigInt`. The FIFO accepts decimal strings and emits canonical decimal strings. Division rounds half-up to 24 decimal places. PostgreSQL persists token quantities at 18 decimal places and realized match monetary values at 18 decimal places; aggregate metric columns retain their existing database scale.

Where provider/parser code has already converted a raw quantity to a JavaScript number before Trader Arena receives it, the original precision cannot be reconstructed. The ingestion path preserves string values where the upstream parser supplies strings and avoids a second conversion through `Number` before storing database numeric fields.

## Inputs and ordering

An accounting event includes:
- transaction signature and normalized leg index
- timestamp
- mint
- kind: buy, sell, transfer_in or transfer_out
- token quantity
- USD quote value or null
- USD fee value or null

Duplicate normalized events are filtered by signature, leg, mint and kind. Events are ordered by timestamp, signature and leg index for deterministic replay.

## FIFO purchases

For a priced buy with a known fee:
- cost = quote value in USD + fee in USD
- unit cost = cost / acquired token quantity
- append a FIFO lot with unit cost

For a missing quote or unknown fee:
- append a FIFO lot with null unit cost
- record its quantity in unknown-basis inventory

A null cost is never treated as zero cost.

## External transfers

A transfer-in creates a FIFO lot with unknown acquisition basis. It is not treated as a buy and does not increase the eligible-trade sample. A transfer-out removes FIFO inventory without generating realized PnL. An unmatched withdrawal quantity is separately reconciled.

Cross-wallet basis continuity is not implemented. A transfer to another tracked wallet remains unknown basis there until wallet-link accounting and transfer attribution are implemented.

## FIFO sales and realized trade ledger

A sale consumes the oldest open lot first. Sale proceeds and exit fees are allocated to each matched lot in proportion to matched quantity divided by total sale quantity. Known-basis lot matches recognize net proceeds less lot cost. Unknown-basis inventory is removed but never reported as a zero-cost win. Amounts exceeding locally tracked inventory are unmatched and excluded from realized PnL.

Every fully priced, known-basis lot-to-sale match is persisted in `realized_trade_matches`, including source buy signature, sale signature, leg indexes, quantity, entry price, cost basis, gross proceeds, exit fee, net proceeds, realized PnL, acquisition/close timestamps and holding seconds. The rows are deterministic products of a full FIFO replay, not separately accumulated deltas.

The positions, remaining FIFO lots and realized match ledger are replaced in one PostgreSQL RPC transaction. A failed insert rolls the replacement back. Unique keys include wallet and event leg so multi-leg ledger rows can be represented without colliding.

`closed_trades` and win rate count fully matched, fully priced sell events whose basis is known. A match record represents one sale-to-acquisition-lot allocation; it is not necessarily a user-intended round trip or full liquidation of the token position.

## Fees and price provenance

Stablecoin-quoted activity uses the quote amount as USD value. SOL-denominated trades require a historical SOL/USD mark from Birdeye. Network fee cost is derived from Helius `meta.fee` lamports and valued using the same historical mark. If a non-zero network fee cannot be valued, the fee remains unknown; the affected buy/sell is not treated as fully priced.

Birdeye prices use the midpoint of the containing minute. This is an explicit approximation, not the exact execution tick.

## Unrealized valuation and history

Open positions are valued using DEX Screener's public Solana token endpoint. The provider chooses the qualifying pool with the highest reported liquidity where the tracked mint is the base token, and rejects non-positive prices or zero-liquidity pools. Price source and observed time are recorded. The market value includes priced open-token quantity; unrealized PnL includes only quantity with known acquisition basis. Missing prices remain null and reduce valuation completeness.

One portfolio snapshot is maintained per wallet per UTC day and updated by the latest successful accounting rebuild that day. It is not a continuous equity curve or an end-of-day close.

## Metrics

- Realized PnL: recognized matched lot proceeds less cost.
- Unrealized PnL: current mark less known remaining cost basis, for known-basis quantity only.
- ROI: realized PnL divided by known cost basis sold; not money-weighted or time-weighted portfolio return.
- Profit factor: gross realized profit divided by gross realized loss.
- Win rate: positive fully matched, fully priced sale events divided by fully matched, fully priced sale events.
- Maximum drawdown: realized-PnL event drawdown, not mark-to-market portfolio equity drawdown.

Reputation scoring continues to require minimum sample size and coverage. Incomplete history, unsupported swap records, unmatched quantity, unknown basis or missing marks prevent a wallet from being treated as fully reconciled.

## Remaining limits

- The current upstream parser writes one normalized event leg per transaction signature; migration 008 permits multiple legs, but parser-side full multi-leg decomposition is not implemented. Token-to-token and ambiguous swaps remain excluded from FIFO and make the wallet incomplete.
- Cross-wallet transfer cost-basis carryover is not implemented.
- SOL historical quote marks use a minute midpoint rather than an execution tick.
- DEX Screener marks are indicative pool prices, not executable liquidation quotes; thin or manipulated pools can distort marks.
- Parser coverage for Pump.fun, PumpSwap, Raydium and Jupiter still needs real fixtures and live wallet validation. No protocol completeness claim is made.
- ROI is not capital-flow adjusted. Drawdown is realized-only. Time-weighted returns, average holding duration by strategy and concentration/risk exposure are not yet computed.
- Daily snapshots are latest samples per UTC day, not end-of-day equity.
- The Neon baseline in db/migrations/0001_neon_baseline.sql defines the leg indexes, realized ledger and atomic accounting RPC.
