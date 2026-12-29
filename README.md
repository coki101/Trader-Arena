# Trader Arena

Trader Arena is a Solana-native trader intelligence MVP: public wallet tracking, normalized on-chain activity, FIFO realized PnL, explainable reputation and social trading primitives.

Repository: https://github.com/coki101/Trader-Arena

## Product scope

- Next.js App Router application with a dark trading-terminal UI.
- Solana Kit / Wallet Standard wallet connection.
- Server-verified Sign-In With Solana (SIWS); no transaction signing or custody.
- Neon PostgreSQL as the only application database.
- Helius historical wallet backfill and incremental refresh.
- Pinned Blixtrade parser for normalized Solana activity.
- Birdeye historical token/SOL price marks.
- Decimal FIFO cost-basis calculation, open lots and realized-trade ledger.
- Reconciliation reports and versioned reputation score with sample/coverage gates.
- Wallet watchlists, public trader profiles and qualified leaderboard.
- Alpha Calls, scheduled resolution, Battles and verified-wallet entry.
- Neon-backed ingestion queue, cron endpoint and operational audit commands.

## Database and authentication

- Runtime database: Neon PostgreSQL using the pooled DATABASE_URL.
- Migrations and data transfer: direct DATABASE_URL_UNPOOLED.
- Wallet identity: SIWS challenge, Ed25519 signature verification on the server and an opaque HttpOnly session cookie.
- All database access is server-side. No database URL, Neon API key or SQL connection is exposed to the browser.
- Supabase is not a runtime dependency. A previous Supabase database can be used as a one-time source for public-schema data import; see docs/development-setup.md.

## Local setup

Requirements: Node.js 22+, npm and PostgreSQL client utilities (psql, pg_dump, pg_restore) for migrations/import.

    cp .env.example .env.local
    npm install

Set DATABASE_URL to the Neon pooled connection string and DATABASE_URL_UNPOOLED to the direct connection string.

Apply the baseline schema:

    npm run db:push
    npm run db:verify

Run the application:

    npm run dev

## Commands

- npm run dev — local development
- npm run db:push — apply Neon SQL migrations
- npm run db:verify — verify Neon schema and migration ledger
- npm run accounting:verify — verify accounting tables and RPC
- npm run accounting:backfill -- --dry-run — preview wallet jobs
- npm run accounting:full-backfill — replay tracked wallet history
- npm run accounting:audit — export data-quality and Solscan evidence reports
- npm run accounting:verify-chain -- --limit=50 — compare Helius balances/fees and FIFO arithmetic
- npm run accounting:verify-chain -- --with-solscan --limit=50 — also query Solscan Pro
- npm run typecheck, npm run lint, npm test, npm run build — code checks

## Required environment

- DATABASE_URL
- DATABASE_URL_UNPOOLED
- HELIUS_API_KEY
- BIRDEYE_API_KEY
- CRON_SECRET
- NEXT_PUBLIC_APP_URL

Optional: SOLSCAN_API_KEY for automated comparison against Solscan Pro.

## Known product gaps

- Multi-hop and token-to-token swap accounting remains excluded from PnL; affected wallets are withheld from reputation ranking.
- Cross-wallet transfer-cost carryover is not implemented.
- Current DEX pool marks are indicative, not executable liquidation prices.
- ROI is not money-weighted or time-weighted; drawdown is based on realized PnL rather than full mark-to-market equity.
- Protocol coverage and parser output precision require more real transaction fixtures before complete coverage can be claimed.
- Rate limiting, SIWS abuse controls and production monitoring remain release gates.
- This repository refactor does not itself apply migrations, import production data, run real wallet backfills or verify a live deployment.

See docs/accounting-limitations.md, docs/roadmap.md, and docs/accounting-operations.md.

## Accounting policy

Unknown basis and unsupported swaps are never treated as profitable PnL. Missing prices and missing transaction parsing remain explicit quality gaps. Wallets are withheld from ranking unless history, parser coverage, pricing coverage and FIFO reconciliation meet the configured gates.

## License

Application code is MIT. Reused components and exact upstream revisions are documented in THIRD_PARTY_NOTICES.md.
