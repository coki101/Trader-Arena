# Price data sources

## Current valuation — DEX Screener

- Endpoint: `GET https://api.dexscreener.com/tokens/v1/solana/{comma-separated-mints}`
- No API key is required by the official public API reference.
- Up to 30 token addresses per request.
- Published endpoint rate limit: 300 requests/minute for token/pair lookup.
- The implementation selects the Solana pool where the tracked mint is the base token, requires a positive USD price and positive reported liquidity, then chooses the pool with the highest reported USD liquidity.
- Provider, observation time and price are persisted.
- This is an indicative pool mark, not an executable liquidation quote. Liquidity and token quality remain important caveats.

## Historical SOL/USD — Birdeye

The existing integration calls Birdeye historical_price_unix at the midpoint of the containing minute. It requires `BIRDEYE_API_KEY`; this is an approximation and depends on the account's plan and rate limits. No paid upgrade is required by this code path, but the free quota must be checked against the actual account.

## Missing prices

A token price is labelled stale when its latest stored observation is older than 15 minutes. A token without a qualifying pool mark remains unpriced. Missing price is never replaced with zero or a guessed price. Partial portfolio totals exclude unpriced positions and must be displayed with the unpriced-position count.
