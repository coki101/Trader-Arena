# Architecture

## Shape

Trader Arena is a modular monolith. Next.js App Router hosts the UI and typed route handlers. Supabase PostgreSQL is the source of truth. A scheduled route drains a small Postgres-backed ingestion queue. The app does not deploy independent services until measured load requires them.

Browser
  ├─ Solana Wallet Standard / Solana Kit
  └─ Supabase Web3 sign-in (message signature; no transaction)
        |
        v
Next.js App Router
  ├─ UI: dashboard, watchlist, leaderboard, wallet profile, calls
  ├─ API: auth-bound wallet tracking, public read endpoints
  ├─ Providers: Helius history, Birdeye historical marks
  └─ Modules
       ├─ ingestion: Postgres job -> Helius page -> normalizer
       ├─ accounting: persisted buys/sells -> FIFO lots
       └─ reputation: sample/coverage gates -> versioned score
        |
        v
Supabase PostgreSQL
  ├─ auth-linked profiles and connected wallets
  ├─ tracked wallets, watchlists, transactions, swaps
  ├─ positions, lots, metrics and score snapshots
  ├─ Alpha Calls / battles / social schema
  └─ ingestion jobs, cursors and audit logs

## Boundaries

- Browser code receives only the Supabase public URL/anon key and public read APIs.
- The Supabase service-role key, Helius key, Birdeye key and cron secret are server-only.
- Wallet signatures authenticate an address; Trader Arena never asks for seed phrases, private keys or token approvals.
- Public wallet activity is indexed from chain data. A wallet address is not proof of a real-world identity.
- Helius transaction parsing is an external-data boundary. Every record is keyed by wallet and signature, deduplicated and stored with the original timestamp.
- Unknown basis and unsupported swap routes remain explicit. They are not zero-valued trades.

## Persistence strategy

Use Supabase JS for server-side access and SQL migrations for the schema. Do not mix Prisma, Drizzle or direct pg pools into the app. A service-role Supabase client is used only after request JWT verification and explicit authorization checks in API handlers. Public read policies still exist for direct Supabase usage; service-role calls must not be treated as automatically authorized user actions.

## Provider interfaces

- fetchWalletHistory(address, paginationToken) obtains one Helius history page.
- getHistoricalTokenUsd(mint, timestamp) obtains a minute-bucket historical Birdeye USD mark.
- parseWalletTx(tx, address) classifies raw transaction balance deltas through the pinned Blixtrade parser.

Hyperliquid is intentionally not implemented in the initial release. The provider layout allows another chain/exchange adapter later without changing product modules.

## Failure behaviour

Provider errors keep the job retryable and write a bounded error message to the tracked wallet. Cursor advancement happens only after a page has been persisted. If a provider price is missing, the trade is retained but its USD amount/basis remains null. A wallet with incomplete history is excluded from reputation ranking.
