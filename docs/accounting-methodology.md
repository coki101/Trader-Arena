# Accounting methodology

## FIFO

Buys create lots. A priced buy is known basis only when both execution value and fee USD are known. The lot unit cost is (buy quote value + fee) / acquired quantity.

Sells consume oldest lots first. Net proceeds are sale quote value minus known fee. Proceeds are allocated by the fraction of total sold quantity matched to each lot. Unknown-cost lots are closed without recognizing their sale proceeds as profit. Unmatched sale quantities and proceeds are excluded from realized PnL.

Transfer-in creates an unknown-basis lot. Transfer-out consumes inventory FIFO without generating sale proceeds or PnL. Airdrops and other unknown inflows must not be assigned a fabricated price.

## Realized ROI

Where available, realized ROI is realized PnL divided by the known acquisition cost basis of quantities closed. It is not divided by current portfolio value. This is a realized-only denominator and does not include unrealized open positions or external capital flows.

## Unrealized PnL

For a priced position, market value is total open quantity multiplied by the selected DEX pool mark. Unrealized PnL is calculated only for the quantity with known basis: (known-basis quantity × current mark) − remaining known cost basis. Unknown-basis inventory contributes to portfolio market value but not to unrealized PnL.

## Important limits

Current implementation uses JavaScript number arithmetic and minute-bucket historical SOL/USD approximations. It is an auditable product MVP, not tax advice, tax-lot reporting or institutional accounting.
