# PnL metrics and definitions

- Realized PnL: sum of recognized matched sell proceeds less matched known acquisition cost.
- Unrealized PnL: current market mark less remaining known cost basis, only for known-basis quantity.
- Portfolio value: sum of priced open-token quantities × current USD mark. Partial valuation is labelled and unpriced positions are excluded from the subtotal.
- ROI: realized PnL / realized known cost basis. It is not total return on contributed capital.
- Win rate: fully matched, fully priced sell events with positive recognized PnL / fully matched, fully priced sell events.
- Closed trades: fully matched, fully priced sell events. It is not guaranteed to represent user-intended round trips.
- Profit factor: gross recognized realized profit / absolute gross recognized realized loss. Null when there are profits but no losses.
- Maximum drawdown: current FIFO module computes drawdown over cumulative realized PnL events, not mark-to-market portfolio equity. Treat it as realized-PnL drawdown only.
- Average holding time, daily/weekly returns and capital-flow-adjusted ROI are not yet available.
- Exposure concentration is not yet available; position value is available only when a valid current price is returned.

Metrics are withheld or labelled incomplete when history is capped, unsupported swap events exist, or price/basis coverage is missing.
