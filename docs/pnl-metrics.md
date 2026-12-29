# PnL metrics and definitions

- **Realized PnL:** recognized matched lot sale proceeds less matched known acquisition cost and allocated exit fee.
- **Unrealized PnL:** current mark less known remaining cost basis, only for known-basis inventory.
- **Portfolio value:** sum of priced open-token quantities multiplied by current USD pool mark. Partial valuation is labelled; unpriced positions remain excluded from the subtotal.
- **Realized ROI:** realized PnL / known cost basis sold. It is not total return on contributed capital and is not capital-flow adjusted.
- **Win rate:** positive fully matched, fully priced sell events / fully matched, fully priced sell events.
- **Closed trades:** fully matched, fully priced sell events whose acquisition basis is known. The persistent ledger stores each sale-to-acquisition-lot match; one sale can produce multiple rows.
- **Profit factor:** gross recognized realized profit / absolute gross recognized realized loss. It is null when there are profits but no losses.
- **Maximum drawdown:** drawdown over cumulative realized PnL events, not mark-to-market portfolio equity.
- **Holding time:** the lot-to-sale ledger records acquisition-to-sale seconds for each matched slice; strategy-level average holding-time analytics are not yet exposed.
- **Completeness:** wallets with unsupported swaps, unmatched sales/withdrawals, unknown acquisition basis, unpriced open positions or capped history are not eligible for reputation ranking.
