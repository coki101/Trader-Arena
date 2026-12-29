# Accounting methodology

## Numeric representation

Critical token quantities, cost basis, proceeds, fees and PnL are represented as base-10 decimal strings and calculated by the BigInt-backed helpers in `src/lib/decimal.ts`. PostgreSQL stores these values in `numeric` columns. The DEX Screener price adapter preserves the provider's decimal string rather than converting it to a JavaScript binary floating-point value.

The decimal helper's division operation currently uses an explicit 24-decimal-place precision with half-up rounding. This is a bounded precision policy, not mathematically exact rational arithmetic; calculations requiring non-terminating quotients can therefore still incur a bounded rounding difference. For supported normalized events, persisted token and supported quote amounts are rebuilt from Helius raw integer balance values and their decimal scales rather than from the Blixtrade parser's JavaScript-number amount fields. The parser is retained as a classifier, so its number-based classification remains a possible source of unsupported or invalid events.

## FIFO

Buys create lots. A priced buy is known basis only when both execution value and fee USD are known. The lot unit cost is (buy quote value + fee) / acquired quantity.

Sells consume oldest lots first. Net proceeds are sale quote value minus known fee. Proceeds are allocated by the fraction of total sold quantity matched to each lot. Unknown-cost lots are closed without recognizing their sale proceeds as profit. Unmatched sale quantities and proceeds are excluded from realized PnL. The current ingestion adapter does not claim complete instruction-level multi-leg decomposition; transactions with multiple changed non-quote token mints are withheld from FIFO.

Transfer-in creates an unknown-basis lot. Transfer-out consumes inventory FIFO without generating sale proceeds or PnL. Airdrops and other unknown inflows must not be assigned a fabricated price.

## Realized ROI

Where available, realized ROI is realized PnL divided by the known acquisition cost basis of quantities closed. It is not divided by current portfolio value. This is a realized-only denominator and does not include unrealized open positions or external capital flows. FIFO no longer presents drawdown from this realized-only series. Portfolio-equity drawdown stays unavailable until a complete equity history includes valued open positions and capital movements.

## Unrealized PnL

For a priced position, market value is total open quantity multiplied by the selected DEX pool mark. Unrealized PnL is calculated only for the quantity with known basis: (known-basis quantity × current mark) − remaining known cost basis. Unknown-basis inventory contributes to portfolio market value but not to unrealized PnL.

## Price timestamp semantics

The stored `observed_at` timestamp is when Trader Arena fetched the provider response. DEX Screener does not supply a quote-level update timestamp in the fields currently consumed by this adapter. Therefore this timestamp is not proof of the underlying pool quote's age; a price freshness claim must not be inferred from it alone.

## Important limits

This methodology is an auditable product MVP, not tax advice, tax-lot reporting or institutional accounting.
