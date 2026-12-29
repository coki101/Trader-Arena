# Reputation engine

## Model

The current model identifier is 2026-12-29-v1. The weighted score is:

- Performance: 35% — realized PnL divided by known matched cost basis, transformed and clamped to 0-100 around a neutral midpoint.
- Profit factor: 25% — gross realized gains divided by gross realized losses, capped at a factor of 3 before scaling.
- Consistency: 20% — win rate across fully matched, known-basis, priced exits.
- Risk: 20% — 100 minus the realized trade-level maximum drawdown percentage.

The model is implemented in src/modules/reputation/score.ts.

## Eligibility gates

A wallet receives no public reputation score unless both conditions pass:

- At least 20 fully matched, priced closed trades.
- At least 90% accounting coverage.

The data coverage ratio currently compares normalized eligible trade records with trades whose quote and fee are priced. Incomplete Helius history forces reported coverage to zero and suppresses ranking until full pagination is complete.

## Confidence

Confidence is the smaller of closed_trades / 50 and 1, multiplied by coverage, on a 0-100 scale. This is an explanatory heuristic, not a statistically calibrated confidence interval.

## Interpretability

The API and wallet profile expose score version, confidence, score reason, closed trade count and coverage. Scores are reproducible for a given input set and model version; snapshots record the output for later comparison.

## Known limitations and risks

- Maximum drawdown is calculated on the realized trade-level PnL curve, not total portfolio equity. Unrealized losses and intra-trade excursions are not included.
- Return is based on recognized matched realized PnL and known matched cost. External transfers, token-for-token swaps and unknown acquisition basis are excluded.
- The current model has no robust volatility-adjusted return or market-regime adjustment.
- A single wallet can be split across addresses. Trader-level aggregation requires a defensible wallet-link/claim process before it is introduced.
- A confidence heuristic should not be marketed as a probability of future success.
- Scoring weights and thresholds need backtesting and user research before public leaderboards are promoted.

Never describe the score as a guarantee or investment recommendation. Publish the exact model version and its limitations with each score.
