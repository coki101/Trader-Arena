> Historical source-selection audit from 2026-12-29. Supabase was the planned persistence/auth layer at the time of this audit. The application has since moved to Neon PostgreSQL and server-verified SIWS; see docs/architecture.md and docs/authentication.md for current architecture.\n\n# Repository audit

**Audit date:** 2026-12-29  
**Destination:** https://github.com/coki101/Trader-Arena  
**Initial destination state:** public, default branch main, size 0, write access available. It was initialized by this implementation; no pre-existing files or commits were overwritten.

## Scope and method

This is an implementation-oriented audit of each candidate's default branch, Git metadata, root license, package manifest, relevant source modules, and representative tests. It is not a full line-by-line security audit of every file in every upstream repository. The revisions below are the exact revisions inspected and/or pinned. Re-run the audit before upgrading any upstream dependency.

| Repository | Functionality actually inspected | Reuse strategy | License | Decision |
|---|---|---|---|---|
| solana-foundation/templates | Next.js starter, Solana Kit client/provider, wallet discovery, SIWS message and Supabase Web3 sign-in, session matching, Zod env validation; inspected wallet auth and provider source plus README | Adapt wallet auth/provider pattern; no full starter import | MIT | EXTRACT MODULE |
| solana-foundation/trading-portfolio | Helius swap-event normalization, transfer fallback, cost-basis aggregation, wallet/price provider code, portfolio tests | Keep as reference for swap semantics, coverage and regressions; do not use its PnL as the canonical production engine | Apache-2.0 | USE AS REFERENCE |
| blixtrade/solana-wallet-tracker | Raw transaction balance-delta parser, quote/fee classification, token info and current SOL price helpers; inspected parser tests and type declarations | Runtime Git dependency pinned to exact commit; use as first-pass parser and label ambiguous/multi-leg swaps conservatively | MIT | INTEGRATE |
| blixtrade/solana-pnl-tracker | Pure PnL roll-up, transfer handling, unmatched sale proceeds, stablecoin conversion, test fixtures | Regression reference only; its holdings allocation is average-cost, not FIFO | MIT | USE AS REFERENCE |
| DoradoDevs/solana-wallet-pnl-tracker | Balance-delta parser, DEX parser router, FIFO engine, monorepo packages and dependencies | Reference FIFO structure and parser fallback ideas; do not import the Prisma/Redis/BullMQ stack. FIFO sale-without-lots behavior must not be copied | MIT | USE AS REFERENCE |
| blixtrade/pump-fun-tracker | PumpPortal feed connection/reconnect, create/migration parsing, text sanitization and filter tests | Optional later token discovery module; not part of wallet accounting MVP | MIT | DEFER |
| helius-labs/helius-sdk | Current SDK method surface and examples, package manifest, getTransactionsForAddress usage | Use current Helius RPC method directly; do not add SDK dependency while its current Kit peer range conflicts with selected Solana Kit 8.x foundation | MIT | USE AS REFERENCE |

## Exact upstream revisions

| Repository | Default branch | Inspected commit SHA | License |
|---|---|---|---|
| solana-foundation/templates | main | f4db6e9e48f07d09ae03b90ab11d53269015f752 | MIT |
| solana-foundation/trading-portfolio | main | f0454d60839bdead1a421f9f874f75171777599d | Apache-2.0 |
| blixtrade/solana-wallet-tracker | main | 6b3b2955623b9b09f3c99890d4cf87941c7c6d94 | MIT |
| blixtrade/solana-pnl-tracker | main | cb6a0f5ff966018a08009107a3a9a83ec2565fcd | MIT |
| DoradoDevs/solana-wallet-pnl-tracker | main | 1aaeda86199f8d39f3249f1818683e487154e4aa | MIT |
| blixtrade/pump-fun-tracker | main | b4d617dde0f8bbc0bf123e8de0e042e3be07a2f8 | MIT |
| helius-labs/helius-sdk | main | f443c39689a058e742939a11645cb8eae611e121 | MIT |

Commit dates and repository activity were checked via GitHub metadata on 2026-12-29. A commit SHA is a content pin; it is not a claim that the upstream project has passed Trader Arena's tests. Direct npm dependencies are pinned exactly in package.json. A package-lock.json has not yet been generated, so the complete transitive dependency graph is not yet locked for reproducible installs.

## Technical findings

### A. Solana Foundation Supabase Auth template

The template uses Next.js, Supabase Web3 authentication, Solana Kit and Wallet Standard APIs. Its wallet-auth module creates an SIWS-style message with domain, URI, nonce and issue time, requests a signature from the currently connected wallet, and serializes auth session mutations. Its auth provider checks the session's Solana identity claims against the currently connected address.

Trader Arena adapts this pattern in src/modules/auth/wallet-auth.ts and src/components/providers. The adaptation is attributed in the source and in THIRD_PARTY_NOTICES.md. The app does not import the template's unrelated account-transfer UX or its full UI component tree.

### B. Solana Foundation Trading Portfolio

The inspected portfolio swap module uses Helius parsed swap events where present and synthesizes a fallback from transfer records. It distinguishes stablecoin/SOL cash legs from token legs and surfaces malformed/unpriced swaps. These are useful semantics.

The portfolio calculation is a stateless API implementation, not a persistent monitoring system. Its cost-basis coverage is based on aggregate spend/bought quantities and average-cost style allocation, not the required FIFO-lot ledger. The inspected transaction provider also contains the older Helius Enhanced Transactions REST path. Those are material blockers to adopting it as the unmodified canonical engine. Apache-2.0 obligations would apply to any future source-code reuse; no production source module from this repo is currently vendored.

### C. Blixtrade Solana Wallet Tracker

The pinned package exports parseWalletTx, tokenInfo, solUsd, and address helpers. parseWalletTx reads raw Solana pre/post token balance changes plus native SOL balance delta and classifies simple buys, sells, token swaps, and transfers. Its tests cover successful/failed transactions, SOL and stablecoin quote legs, rent noise, token-for-token swaps, transfers, and price-cache expiry.

Its parser selects a dominant token leg in ambiguous multi-token activity; it is not a full multi-hop swap accounting engine. Trader Arena therefore stores the parser's classification source, excludes transfer rows from PnL, and does not claim that every multi-leg route is perfectly decomposed.

The exact dependency is pinned in package.json:
github:blixtrade/solana-wallet-tracker#6b3b2955623b9b09f3c99890d4cf87941c7c6d94.

### D. Blixtrade PnL Tracker

The inspected pure computePnl implementation is useful for transfer and unmatched-proceeds regression scenarios. However, the code explicitly allocates cost using the average cost of currently held units. It is not FIFO, and its own documentation describes sales as matching tokens bought earlier in the window. It remains a reference/test oracle for carefully selected cases only.

### E. DoradoDevs Wallet PnL Tracker

This monorepo contains a larger Prisma, Redis, BullMQ, Express and Next.js stack. Importing it wholesale would introduce a second ORM and queue/database architecture alongside Supabase, contrary to the single-source-of-truth design.

The inspected FIFO engine is a useful starting reference, but it treats quantity sold beyond tracked lots as a free acquisition with zero cost. That can produce overstated realized PnL. It also creates lot IDs from process-global counters and wall-clock time, which is not reproducible. Trader Arena's own FIFO engine retains unknown-basis quantities and excludes their proceeds from recognized PnL.

### F. Pump.fun Tracker

The package exposes PumpPortal WebSocket connection, launch and migration parsers, filters, reconnect handling, and text sanitization. It is a useful optional discovery feed but does not solve wallet cost basis or trader reputation. It is deferred so the first release focuses on durable wallet history. Provider terms, uptime and rate constraints must be reviewed before production activation.

### G. Helius SDK

The inspected SDK is MIT-licensed and has current examples for getTransactionsForAddress. Its current package peer range for @solana/kit does not match the Solana Kit 8.x range used by the selected wallet template. Installing both without resolving that peer conflict would be unjustified. The initial server provider calls Helius' documented RPC method directly, keeping the key server-only and avoiding a second Solana Kit dependency graph.

Do not reintroduce the deprecated Enhanced Transactions REST path from old examples. Current ingestion uses getTransactionsForAddress with full transaction details, ascending pagination, successful status and token-account balance-change filtering.

## Solana frontend dependency compatibility (verified 2026-12-29)

The Solana React guide states that wallet plugin 0.23 requires React 19.3.1 or later. The 0.23.0 RPC and wallet plugins require Kit 8.6 or later. Trader Arena now pins:
- @solana/kit 8.7.0
- @solana/react 8.7.0
- @solana/kit-plugin-rpc 0.23.0
- @solana/kit-plugin-wallet 0.23.0
- react/react-dom 19.3.1

The exact pins are in package.json. A package-lock.json is not yet available because package registry access was unavailable from the implementation runtime; transitive dependency reproducibility remains a release gate.

## Test and verification status

- Upstream test source was inspected for the wallet parser, PnL tracker, and portfolio repository.
- Trader Arena has a CI workflow that runs typecheck, lint, unit tests and production build on push/PR.
- GitHub repository content was written through the GitHub API. A local dependency install, Supabase migration execution, Helius live sync and production deployment have not been verified by this audit.
- The most recent GitHub Actions run was reported as failed, but the job API returned no runner steps or log output (runner ID 0). It is therefore not evidence of a source-level test failure, and it does not verify typecheck, lint, unit tests or build.
- The implementation runtime could not reach GitHub or the npm registry to clone/install the full project. A package-lock.json has not been generated, so the transitive dependency graph is not yet locked.
- This document is a source-selection record, not a certification of upstream security or correctness.
