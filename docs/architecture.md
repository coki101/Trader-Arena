# Architecture

## Shape

Trader Arena is a modular monolith. Next.js App Router hosts the UI and server route handlers. Neon PostgreSQL is the source of truth. A scheduled route drains a small Postgres-backed ingestion queue. The app does not deploy independent services until measured load requires them.

    Browser
      ├─ Solana Wallet Standard / Solana Kit
      └─ signs a SIWS challenge (no transaction)
            |
            v
    Next.js App Router
      ├─ Auth API: issue nonce, verify signature, manage HttpOnly session
      ├─ UI: dashboard, watchlist, leaderboard, wallet profile, calls, battles
      ├─ API: server-authorized wallet tracking and public reads
      └─ Modules
           ├─ ingestion: Neon job -> Helius page -> normalizer
           ├─ accounting: persisted buys/sells -> FIFO lots -> realized matches
           └─ reputation: sample/coverage gates -> versioned score
            |
            v
    Neon PostgreSQL
      ├─ profiles, connected wallets and wallet sessions
      ├─ tracked wallets, watchlists, transactions and swaps
      ├─ positions, lots, matches, valuations and metrics
      ├─ Alpha Calls, Battles and social schema
      └─ ingestion jobs, cursors and audit logs

## Boundaries

- Browser code never connects directly to Neon. All SQL runs in server-only Next.js modules.
- Runtime queries use the pooled DATABASE_URL; migrations and data transfer use DATABASE_URL_UNPOOLED.
- Wallet signatures authenticate an address; Trader Arena never asks for seed phrases, private keys or token approvals.
- SIWS challenges are single use, short lived and consumed atomically when a signature is verified.
- A raw session token is stored only in an HttpOnly cookie; Neon stores its SHA-256 hash.
- Public wallet activity is indexed from chain data. A wallet address is not proof of a real-world identity.
- Helius transaction parsing is an external-data boundary. Every record is keyed by wallet and signature, deduplicated and stored with its original timestamp.
- Unknown basis and unsupported swap routes remain explicit. They are not zero-valued trades.

## Persistence and authorization

Neon Postgres is accessed through @neondatabase/serverless in server-only modules. The schema does not expose a browser Data API or public database credentials. Public reads and user-scoped writes are implemented by Next.js API handlers with explicit SQL authorization conditions. The runtime does not rely on Supabase Auth, Supabase RLS roles or a Supabase service-role client.

Neon is a managed Postgres service, not an identity provider. Wallet identity is implemented separately by SIWS signature verification and a server-managed session table.

## Provider interfaces

- fetchWalletHistory(address, paginationToken) obtains one Helius history page.
- getHistoricalTokenUsd(mint, timestamp) obtains a minute-bucket historical Birdeye USD mark.
- parseWalletTx(tx, address) classifies raw transaction balance deltas through the pinned Blixtrade parser.

## Failure behaviour

Provider errors keep the job retryable and write a bounded error message to the tracked wallet. Cursor advancement happens only after a page has been persisted. If a provider price is missing, the trade is retained but its USD amount/basis remains null. A wallet with incomplete history is excluded from reputation ranking.
