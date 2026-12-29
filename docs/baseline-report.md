# Baseline report — 2026-12-29

## Repository state before this milestone

- Repository: https://github.com/coki101/Trader-Arena
- Default branch: `main`
- Baseline HEAD: `c953d7e2a8f9d5d7c75abacd343261f202fbe157`
- Commit message: `docs: record deployment cadence and verification blockers`
- Tree entries: 118
- Inspection method: GitHub API source inspection. No local clone or uncommitted changes were available to inspect.

## Existing implementation preserved

- Next.js App Router, React and TypeScript application.
- Solana Kit / Wallet Standard wallet connection.
- Supabase Web3 signed-message authentication.
- Supabase PostgreSQL migrations, RLS, profiles, connected/tracked wallets, claims, watchlists, provider cursors, ingestion jobs and audit logs.
- Helius `getTransactionsForAddress` provider.
- Blixtrade wallet tracker parser pinned to commit `6b3b2955623b9b09f3c99890d4cf87941c7c6d94`.
- Postgres-backed sync worker, backfill and incremental refresh.
- Existing wallet directory, leaderboard, wallet profile and watchlist.
- Existing later-stage accounting, reputation, Alpha Calls and Battles modules. These were preserved, not redesigned.

## Baseline gaps found against Prompt 02

1. Failed transaction retrieval was filtered out at the Helius provider even though the transaction table supports `succeeded=false`.
2. The parser loop needed an explicit guard so failed transactions cannot become normalized swaps.
3. `/profile` and `/settings` routes were missing.
4. `docs/authentication.md` and `docs/development-setup.md` were missing.
5. The repository has no package lockfile. The transitive dependency graph is not yet reproducibly pinned.
6. Existing CI is configured to run install, TypeScript, lint, Vitest and production build, but its latest run previously returned no runner logs. This milestone does not claim a successful full CI run.
7. Supabase migrations and live Helius/Birdeye calls have not been executed against configured external credentials in this environment.

## Dependency and configuration baseline

- Runtime: Node.js >=22.
- Next.js 16.4.5, React 19.3.1, TypeScript 5.9.2.
- Solana Kit 8.7.0, RPC and wallet plugins 0.23.0.
- Supabase JS 2.76.1, Zod 4.1.12, Vitest 4.1.12.
- Server-only configuration includes Supabase service role, Helius, Birdeye and cron secrets.
- No `DATABASE_URL` is used by the current Supabase JS-only data-access strategy; it is intentionally omitted from `.env.example`.

## Preservation policy

The existing PnL, reputation, Alpha Calls and Battles source is not deleted or rewritten as part of this foundation milestone. Its correctness and production readiness remain separate verification gates.
