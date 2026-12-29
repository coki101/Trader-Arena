# Accounting engine

## Canonical implementation

The canonical application implementation is src/modules/accounting/fifo.ts. It is a deterministic FIFO replay over normalized buy/sell records and preserves unknown basis lots. The Blixtrade wallet tracker is used only for the first-pass transaction parser; its PnL package is not the production accounting engine.

## Inputs

Each trade has:
- transaction signature
- timestamp
- mint
- kind: buy or sell
- token quantity
- USD quote value or null
- USD fee value or null

Trades are sorted by timestamp and then signature for deterministic tie ordering. Provider history is requested in ascending order, but the accounting function sorts defensively.

## FIFO purchases

For a priced buy with a known fee:
- cost = quote value in USD + fee in USD
- unit cost = cost / acquired token quantity
- append a FIFO lot with unit cost

For a missing quote or unknown non-zero fee:
- append a FIFO lot with null unit cost
- record its quantity in unknown_basis_quantity

A null cost is not zero cost.

## External transfers

A transfer-in creates a FIFO lot with unknown acquisition basis. It is not treated as a buy and does not increase the eligible-trade sample. A transfer-out removes inventory from the oldest FIFO lots without generating realized PnL. If a withdrawal exceeds the locally tracked inventory, the unmatched transfer quantity is recorded separately.

This prevents a later sale from incorrectly consuming a purchase made after tokens were first received by transfer. Cross-wallet basis continuity is not implemented yet; a transfer to another tracked wallet remains unknown basis there until wallet-link accounting is added.

## FIFO sales

A sale consumes the oldest open lot first.

For each consumed known-cost quantity:
- allocate only the corresponding fraction of the sale proceeds, based on consumed quantity / total sale quantity
- subtract its known lot cost
- recognize the difference as realized PnL

For each consumed unknown-cost quantity:
- close the quantity from the lot
- do not recognize its proceeds as profit
- increment the unknown-basis-sold quantity

Any sale amount remaining after all tracked lots are consumed is unmatched. Its proceeds are excluded from realized PnL. This is critical for wallets whose history is incomplete or which received tokens from external transfers before the indexed window.

## Fees and price provenance

Stablecoin-quoted buys/sells use the quote amount as USD value. SOL-denominated trades require a historical SOL/USD mark from Birdeye. Network fee cost is kept separate and converted using the historical SOL mark. If a non-zero fee cannot be valued, the transaction does not become a fully priced FIFO lot or close.

Birdeye prices are requested at the midpoint of the containing minute. This is a declared approximation; it is not the exact execution tick. A future upgrade should use execution-level price evidence, pool state or a provider API with exact historical timestamps.

## Exclusions

- Ordinary token transfers are not trades.
- Token-to-token swaps are retained in activity but excluded from current FIFO because their two-sided inventory movement, price translation and basis mapping are not yet decomposed. Any wallet with these unsupported swap events is marked accounting-incomplete and withheld from reputation ranking until the event is handled.
- Multi-leg or ambiguous swaps may be simplified by the upstream balance-delta parser; those must not be presented as complete route attribution.
- Missing prices and acquisition basis remain unknown.
- Current unrealized mark-to-market PnL is not yet implemented. Open positions show quantity and known/unknown cost basis only.

## Output

calculateFifo returns open lots, per-mint position aggregates, known cost basis, unknown-basis quantity, realized PnL, matched cost basis, gross profit/loss, profit factor, fully matched closed trades, win rate, realized trade drawdown, input coverage ratio, unmatched sale quantity, unknown-basis sold quantity and unmatched transfer-out quantity.

## Important implementation gap

Amounts are converted to JavaScript number for calculations. Use a decimal arithmetic library and persist full raw quote/decimal metadata before relying on precise large-value accounting or tax-grade reports. The current module is an auditable MVP implementation, not an accounting opinion or tax product.


## Current valuation extension

The valuation module uses DEX Screener's public Solana token endpoint, batches up to 30 mints per request, selects the highest-liquidity pool where the tracked mint is the base token, and rejects missing/non-positive prices or zero-liquidity pools. It stores source and observation time, updates open positions, and upserts one daily snapshot per wallet. It does not replace historical Birdeye marks used for past SOL-quoted trades.
