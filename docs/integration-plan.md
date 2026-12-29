# Integration plan

## Component ownership

| Capability | Owner in Trader Arena | Upstream source |
|---|---|---|
| Next.js app and route composition | Trader Arena | Solana Foundation starter patterns |
| Wallet connection | Solana Kit + Wallet Standard provider | Solana Foundation starter patterns |
| Wallet signature / session match | src/modules/auth/wallet-auth.ts and /api/auth/* | SIWS specification / Wallet Standard |
| Server-side identity and session | Neon wallet_auth_challenges and wallet_sessions | Custom |
| Wallet history provider | src/providers/helius.ts | Helius getTransactionsForAddress RPC |
| First-pass swap/transfer classification | pinned @blixtrade/solana-wallet-tracker | Blixtrade wallet tracker |
| Historical USD quote marks | src/providers/birdeye.ts | Birdeye historical-price endpoint |
| Persistent storage and transactions | Neon PostgreSQL | Custom SQL baseline and migrations |
| FIFO lots and known-basis accounting | src/modules/accounting/fifo.ts | Custom implementation; Dorado FIFO only a reference |
| Reputation model | src/modules/reputation/score.ts | Custom, versioned and explainable |
| Alpha Calls | Neon + Next.js API routes | Custom |
| Battles and social graph | Neon schema + API modules | Custom |

## Deliberate exclusions

1. No second PnL engine. Blixtrade's PnL module is average-cost and remains a reference. Solana Foundation's portfolio aggregate is also not a persistent FIFO lot ledger.
2. No Prisma. Neon Postgres and the Neon serverless driver are the single persistence access path.
3. No Redis/BullMQ in the first release. The current queue is a Postgres-backed ingestion_jobs table run by a scheduled worker. Add an external queue only after throughput and retry metrics justify it.
4. No Helius SDK package yet. The selected Kit 8.x wallet stack and the inspected SDK peer range are incompatible without further package resolution. A small server-side provider calls the current Helius RPC method directly.
5. No Pump.fun live discovery in the initial wallet-tracking slice. Launch feed integration is optional and separate from account history.
6. No copy trading or private-key handling. The product is read-only and informational.
7. No browser database connection. Authorization and data access are enforced by Next.js server handlers; Neon connection strings remain server-side.

## Pinning and license policy

- Direct GitHub dependencies are pinned to full commit SHAs, not branches.
- npm direct package versions are pinned exactly in package.json. A package-lock.json is still required to lock the transitive dependency graph before production release.
- Every reused component must retain upstream license notice and attribution.
- Any future vendored Apache-2.0 source must include the license, preserve notices, identify modified files and carry any required NOTICE content.
- Upgrades are reviewed against the current audit and regression fixtures before the pin changes.

## MVP implementation order

1. Wallet Standard connect and server-verified SIWS session.
2. Register a connected wallet and track a public wallet.
3. Helius historical pagination with durable cursor and idempotent signature keys.
4. Normalize buy/sell/swap/transfer rows. Unknown cases remain unpriced/unclassified.
5. Rebuild wallet accounting from persisted events with FIFO lots.
6. Store metrics and reputation snapshots; suppress scores under minimum coverage/sample thresholds.
7. Display wallet profile, watchlist and qualified leaderboard.
8. Add call resolution, battle scoring, notifications and deeper social UX only after data-quality tests pass.

## Acceptance gates

- Every sync page is idempotent by (wallet_id, signature).
- A transfer never creates a buy/sell PnL event.
- A sale without known acquisition lots does not realize a zero-cost profit.
- A score is unavailable until both sample size and history coverage thresholds pass.
- Missing credentials produce actionable configuration errors, not fabricated sample data.
- Any ranking or profile shows sync completeness and price/basis coverage.
