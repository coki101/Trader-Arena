# Trader Arena — code cleanup report

**Date:** 2026-12-29  
**Branch:** feat/accounting-ops-verification  
**Pull request:** #1 — https://github.com/coki101/Trader-Arena/pull/1

## Confirmed removals in the Neon branch

| File / module removed relative to main | Previous function | Replacement / rationale | Checks |
|---|---|---|---|
| src/lib/supabase/admin.ts | Supabase server/admin client | Central server-only Neon pool and SQL access in src/lib/db/neon.ts; privileged operations remain server-side | No application import path remains in the reviewed Neon tree; auth and data routes were inspected |
| src/lib/supabase/browser.ts | Browser Supabase client | Browser no longer connects directly to the database; APIs use server-side session and Neon access | No application import path remains in the reviewed Neon tree |
| supabase/migrations/202612290001_initial_schema.sql | Initial Supabase schema | Consolidated Neon baseline db/migrations/0001_neon_baseline.sql | New baseline includes application tables and core constraints; not applied to live DB |
| supabase/migrations/202612290002_atomic_wallet_sync_jobs.sql | Atomic wallet job queue migration | 0001_neon_baseline.sql defines queue claim function, active-job uniqueness and job schema | Source comparison only; live DB unverified |
| supabase/migrations/202612290003_transfer_out_metrics.sql | Transfer-out metrics changes | Consolidated accounting schema in Neon baseline | No live data migration validation |
| supabase/migrations/202612290004_incremental_wallet_refresh.sql | Incremental wallet refresh schema | Neon baseline contains refresh cursor columns and worker schema | No real refresh run |
| supabase/migrations/202612290005_unsupported_swap_quality_gate.sql | Unsupported swap quality flag | Neon baseline includes normalization status, unsupported swap counts and reconciliation status | Source review only |
| supabase/migrations/202612290006_portfolio_and_token_market_data.sql | Portfolio snapshots and token market schema | Neon baseline contains snapshots, token metadata and prices | Not applied in live Neon |
| supabase/migrations/202612290007_accounting_valuation_audit.sql | Valuation audit schema | Consolidated in Neon baseline | Live schema not verified |
| supabase/migrations/202612290008_decimal_fifo_realized_matches.sql | Decimal FIFO match ledger | Neon baseline includes position lots and realized trade matches | Live schema not verified |

These files are removed from the proposed Neon application branch, not erased from Git history. main remains unchanged until the PR is merged.

## Kept intentionally

| File / module | Why it remains |
|---|---|
| scripts/import-supabase-data-to-neon.sh | One-time historical public-schema data import; not used by application runtime |
| db/migrations/0001_neon_baseline.sql | Rebuilds the target schema for a new Neon database |
| db/migrations/0002_accounting_replay_index.sql | Adds the composite index matching the deterministic FIFO replay query |
| src/modules/ingestion/balance-deltas.ts | Reconstructs supported token/quote quantities from raw Helius integer balances |
| tests/* | Protects decimal, FIFO, parser, valuation and reputation behavior; tests must not be deleted to hide failures |
| src/providers/* | Helius, Birdeye and DEX Screener have active ingestion/valuation call sites |
| src/app/api/* | Next.js route handlers are framework-discovered entry points; lack of direct imports is not evidence that they are dead |

## Additional cleanup performed in this stabilization pass

- Replaced per-event amount persistence based on third-party number fields with a raw-balance adapter.
- Removed the misleading realized-PnL-only drawdown calculation and made unsupported portfolio-equity drawdown unavailable.
- Tightened reputation gates so a wallet without defensible equity drawdown is not ranked.
- Removed the behavior that allowed a partial sum of priced tokens to be displayed as total portfolio value.
- Changed Neon migration verify mode so it checks whether the migration ledger exists rather than creating it during a verify-only operation.
- Hardened the legacy import preflight to reject any non-empty public application table, not just profiles or tracked wallets.

## Not deleted in this pass

No additional production source files, routes, providers or public APIs were deleted solely because a static tree made them appear unused. This repository uses Next.js route discovery, worker entry points and provider functions whose consumers may be indirect. A dependency-aware scan (Knip or equivalent), dynamic-reference review and passing regression tests have not run because npm dependencies could not be installed and CI has not allocated a runner.

That is a deliberate safety boundary, not a claim that no dead code exists. The remaining unused-code/dependency scan is **BLOCKED** until the package graph can be installed and executed.

## Deletion validation status

| Validation | Result |
|---|---|
| Supabase runtime clients absent from Neon branch tree | PASS (tree inspection) |
| Old Supabase migrations absent from Neon branch tree | PASS (tree inspection) |
| Neon runtime imports use the central Neon module | PASS for inspected data and route call paths |
| No dead Next.js route removed | PASS (no route deletions in this pass) |
| Dynamic imports / framework route entry points exhaustively scanned | BLOCKED |
| Knip or equivalent dead-code scan executed | BLOCKED |
| Full regression suite after cleanup | BLOCKED |
