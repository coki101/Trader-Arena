# Trader Arena

Trader Arena is a Solana-native trader intelligence MVP: public wallet tracking, normalized on-chain activity, FIFO realized PnL, explainable reputation and social trading primitives.

**Repository:** https://github.com/coki101/Trader-Arena

## What is implemented

- Next.js App Router application with a dark trading-terminal UI.
- Solana Kit / Wallet Standard wallet connection.
- Supabase Web3 Auth signed-message login; no transaction signing or custody.
- Supabase PostgreSQL schema and RLS migration.
- Account profile and session settings pages.
- Helius historical wallet backfill using getTransactionsForAddress with succeeded and failed transaction records persisted separately for auditability.
- Pinned Blixtrade balance-delta parser for simple buys, sells, swaps and transfers.
- Birdeye historical token/SOL price marks.
- Persistent transaction and normalized activity records.
- FIFO cost-basis calculation that preserves unknown basis and unmatched sales.
- Versioned reputation score with minimum sample and pricing-coverage gates.
- Wallet watchlist, public trader profile and qualified leaderboard.
- Alpha Call publication and expiry resolution.
- Battle creation and verified-wallet entry.
- Postgres-backed job queue, cron endpoint, CI workflow and deployment configuration.

## Known product gaps

This is a functional first implementation slice, not yet a production-complete trading reputation platform.

- Wallet ingestion supports the initial historical backfill plus newest-first incremental refresh every five minutes. Each refresh paginates to the previously stored signature marker and rebuilds accounting only after its refresh window is complete. One page is processed per job invocation, so high-volume wallets may lag.
- Multi-hop and token-to-token swap accounting remains excluded from PnL; wallets with these unsupported events are withheld from reputation ranking.
- Unrealized mark-to-market and historical portfolio equity snapshots are not yet implemented.
- Battle result calculation is disabled until comparable period-boundary snapshots exist.
- Follow/feed/comment/reaction/notification UI and write APIs remain to be built.
- API pagination and rate limiting remain production gates.
- Provider credentials, database migrations, live wallet sync and production deployment have not yet been verified in this environment.

See [docs/baseline-report.md](docs/baseline-report.md) for the initial source inspection and implementation verification, docs/roadmap.md for next steps, and docs/repository-audit.md for upstream choices.

## Requirements

- Node.js 22+
- Supabase project with Solana Web3 Auth enabled
- Helius API key
- Birdeye API key for historical USD pricing (needed for SOL-denominated PnL and Alpha Call resolution)

## Local setup

See [docs/development-setup.md](docs/development-setup.md) for full Supabase, Helius and local setup instructions.

```bash
cp .env.example .env.local
npm install
```

Set all required environment values, then apply SQL migrations in supabase/migrations to your Supabase project.

Run the app:

```bash
npm run dev
```

## Commands

- npm run dev — local development
- npm run typecheck — TypeScript checks
- npm run lint — ESLint
- npm run test — unit tests
- npm run build — production build

## Required environment variables

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY
- HELIUS_API_KEY
- BIRDEYE_API_KEY
- CRON_SECRET
- NEXT_PUBLIC_APP_URL

Only the Supabase URL and anon key are exposed to browser code. All other credentials remain server-only.

## Accounting policy

Ordinary token transfers are not purchases or sales. Token-to-token swaps, unpriced quotes and unknown acquisition basis are not treated as profitable PnL. Missing historical data remains unknown; scores are withheld unless history is complete, at least 20 fully priced matched exits exist and accounting coverage is at least 90%.

## License

Application code is MIT. Reused components and exact upstream revisions are documented in THIRD_PARTY_NOTICES.md.


### Accounting verification

- `npm run db:push` — apply pending Supabase migrations and verify 007/008/009.
- `npm run accounting:verify` — probe the accounting schema and atomic RPC.
- `npm run accounting:full-backfill` — replay tracked wallet history after migration 009.
- `npm run accounting:audit` — export data-quality and Solscan evidence reports.
- `npm run accounting:verify-chain` — compare raw Helius balances/fees and FIFO PnL arithmetic; add `-- --with-solscan` and `SOLSCAN_API_KEY` for a Solscan Pro cross-check.
