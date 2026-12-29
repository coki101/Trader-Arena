# Trader Arena

Solana-native trader intelligence: wallet tracking, normalized swaps, auditable FIFO accounting and explainable reputation.

## Status

The first implementation slice is being built as a modular Next.js monolith. It prioritizes verified wallet identity, transparent data coverage and reproducible accounting over speculative rankings.

## Requirements

- Node.js 22+
- A Supabase project with Solana Web3 authentication enabled
- A Helius API key for indexed transaction history
- A Birdeye API key for historical SOL/USD pricing (optional; without it, SOL-denominated trades remain unpriced)

## Setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

Set the variables described in `.env.example`, then apply the SQL migrations in `supabase/migrations` to your Supabase project.

## Commands

- `npm run dev` — local development
- `npm run typecheck` — TypeScript checks
- `npm run lint` — ESLint
- `npm run test` — unit tests
- `npm run build` — production build

## Accounting policy

Only detected swaps with a defensible quote are classified as buys or sells. Ordinary transfers are not trades. Missing historical prices or acquisition basis remain unknown and reduce coverage; they are never converted into zero-cost profits. Trader reputation is withheld until sample-size and data-quality thresholds are met.

## Limitations

The initial parser is deliberately conservative. Multi-leg token swaps, unpriced SOL quotes and ambiguous balance movements are excluded from comparable PnL until a deterministic valuation path is available. See `docs/` for architecture, source audit and the implementation roadmap.

## License

Application code: MIT. Reused components and exact upstream revisions are listed in `docs/repository-audit.md` and `THIRD_PARTY_NOTICES.md`.
