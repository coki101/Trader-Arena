# Trader Arena — codebase audit

**Audit date:** 2026-12-29  
**Repository:** https://github.com/coki101/Trader-Arena  
**Reviewed branch:** feat/accounting-ops-verification  
**Default branch:** main  
**Pull request:** #1 — https://github.com/coki101/Trader-Arena/pull/1  
**Scope:** GitHub tree/diff review, package/configuration review, targeted inspection of Neon data access, migration/import scripts, SIWS routes, ingestion, accounting, valuation, reputation, worker queue, providers, CI and relevant tests. No dependency installation or code-execution environment was available; this is not a claim that every source line or runtime path was executed.

## Executive status

**PARTIALLY COMPLETED — not production-ready.**

The reviewed branch is the most complete implementation and is 142 commits ahead of main, with no commits behind at the time of inspection. PR #1 remains open and unmerged. It moves application persistence from Supabase to Neon PostgreSQL and replaces the previous Supabase Web3 Auth path with server-verified SIWS sessions stored in Neon.

The following points remain release blockers: no successful CI job has executed the pipeline; no npm lockfile exists; Neon migrations have not been applied to the live project; no historical import or real Helius backfill has been run; and multi-leg parsing, cross-wallet basis carryover and portfolio-equity drawdown are not fully implemented.

## Findings by severity

### CRITICAL

| Finding | Evidence / impact | Action and current state |
|---|---|---|
| External accounting state is unverified | No live Neon schema check, production data import, Helius backfill or independent reconciliation has been run. Code correctness alone cannot establish real wallet accounting correctness. | Remains BLOCKED on live credentials and a controlled environment. |
| CI has not executed any validation step | Main CI runs 52618881009, 52619272898 and 52619613251 failed before runner allocation; run 52618881009 was also retried once. In every inspected job, runner_id = 0, runner name is empty and steps = []. A separate minimal workflow with only one echo step failed identically in run 52619169158 using ubuntu-latest. No job logs were created. | The failure is isolated from npm, TypeScript, tests, application code and the main CI workflow definition. GitHub Actions runner provisioning/account-level restrictions remain possible, but the specific cause is not exposed by available run/job metadata. Workflow cancellation behavior was also disabled to prevent overlapping runs from cancelling one another. |
| Portfolio drawdown is not supported by the current data model | The FIFO replay does not include a complete historical mark-to-market equity curve or deposits/withdrawals. Realized PnL alone is not portfolio equity. | FIFO now returns drawdown as unavailable; reputation eligibility is withheld until a valid equity series is supplied. |

### HIGH

| Finding | Evidence / impact | Action and current state |
|---|---|---|
| Upstream parser returns approximate JavaScript-number quantities | The pinned Blixtrade package types tokenAmount and quoteAmount as number and converts balance changes through Number(...). Persisting those outputs can lose raw token precision. | Ingestion now reconstructs supported token/quote quantities from Helius raw integer balances; parser is retained for classification only. Tests have been added but not executed. |
| Token-to-token and multi-leg coverage is incomplete | The pinned parser emits one dominant activity leg. More than one changed non-quote token mint cannot safely be represented as one FIFO trade. Same-mint multi-operation and multi-hop instruction decomposition remain unresolved. | Multi-non-quote-mint events are recorded as unsupported and excluded from ranking. No fabricated decomposition. |
| Cross-wallet acquisition basis is not carried | Transfer-in has unknown basis; transfer-out consumes local FIFO lots. Ownership evidence and synchronized inventory across wallets are not linked. | Remains a known limitation; do not infer wallet ownership from similar activity. |
| Authentication migration lacks executed end-to-end verification | Source inspection shows SIWS challenge issuance, Ed25519 verification, single-use nonce consumption and opaque HttpOnly session hashes in Neon. Login, wallet linking, logout and authorization have not been run as end-to-end tests in this environment. | Architecture implemented; runtime regression validation BLOCKED. |
| Lockfile absent | No package-lock.json, npm shrinkwrap, yarn or pnpm lockfile exists. Transitive versions are not reproducibly pinned. | Do not fabricate a lockfile; generate it with npm in a dependency-enabled environment, then switch CI to npm ci. |

### MEDIUM

| Finding | Evidence / impact | Action and current state |
|---|---|---|
| Partial valuation could be mistaken for a full total | Summing only priced positions while marking the snapshot partial creates an incomplete amount that can be mistaken for total portfolio value. | Fixed: only complete valuations expose total value/unrealized PnL; a previous complete snapshot keeps its original capture time. |
| Price timestamp is fetch time, not exchange quote time | The consumed DEX Screener fields do not provide a quote-level update timestamp. | Stored semantics remain explicitly provider-fetch-time; do not infer quote age from it. |
| Replay safety cap | FIFO loads at most 50,000 events and uses a 50,001st sentinel to detect truncation. | Histories above cap remain incomplete and non-rankable. Pagination for arbitrarily large replay remains future work. |
| Worker lease recovery requires monitoring | Jobs older than 15 minutes in processing are requeued. | Queue claims use FOR UPDATE SKIP LOCKED and a unique active-job index; real concurrent-worker behavior and long-running lease behavior have not been load-tested. |
| Query/index performance not benchmarked | A composite replay-order index was added based on the actual wallet/time/signature/leg query shape. | No EXPLAIN ANALYZE against representative Neon data was run; measured speedup is unknown. |
| Dependency/security audit not executed | Package manifest was reviewed, but npm audit, dependency reachability and vulnerability checks require installing the dependency graph. | BLOCKED pending a clean install in CI/local. |

### LOW

| Finding | Evidence / impact | Action and current state |
|---|---|---|
| Additional dead-code removal not proven safe | The repository is a Next.js app with route-discovered entry points and dynamic worker/provider references. A source tree alone cannot prove every export/file is unused. | No additional production module was removed without a dependency-aware usage scan and passing regression suite. |
| DEX Screener liquidity filter is permissive | The current selector requires liquidity above zero, not a validated liquidity floor. | Retained as a coverage choice; thin pools can still produce misleading marks and must be shown as indicative. |

### INFORMATIONAL

- Runtime database access is centralized in src/lib/db/neon.ts, marked server-only, and uses the pooled DATABASE_URL. The migration runner uses direct DATABASE_URL_UNPOOLED.
- Neon is the application database target. Neon is not an authentication provider; SIWS verifies wallet signatures and the app stores session token hashes in Neon.
- The one-time scripts/import-supabase-data-to-neon.sh is a historical data importer, not a runtime Supabase dependency. It now refuses import if any public application table other than the migration ledger contains rows.
- The branch removes the old Supabase runtime client files and Supabase migration directory from the application branch. main remains unchanged and still has the old Supabase files until PR #1 is reviewed and merged.
- Decimal calculations use BigInt-backed base-10 strings. Division uses 24 decimal places with half-up rounding; PostgreSQL NUMERIC scales and application precision policies still need data-level validation.

## Architecture and module review

| Area | Inspected implementation | State |
|---|---|---|
| Database | src/lib/db/neon.ts, pooled Neon runtime connection, withTransaction, direct migration connection | Consolidated in branch; live connection blocked |
| Migrations | db/migrations/0001_neon_baseline.sql, 0002_accounting_replay_index.sql, scripts/migrate-neon.mjs | Reproducible script in branch; DB application unverified |
| Authentication | /api/auth/challenge, /api/auth/verify, /api/auth/session, /api/auth/signout, SIWS challenge/session tables | Implemented by source; flows not E2E verified |
| Ingestion | Helius getTransactionsForAddress, page cursor, persisted normalization outcomes, pinned Blixtrade classification | Raw amount adapter improved; provider backfill blocked |
| Accounting | BigInt decimal helpers, FIFO lot ledger, transfer unknown basis, realized matches | Unit tests added; not executed |
| Valuation | DEX Screener selected pool mark, batched writes, daily snapshot | Incomplete totals fail closed; no live provider validation |
| Reputation | trade sample/coverage gates and drawdown requirement | Intentionally withheld until equity drawdown exists |
| Workers | Neon job claim function, unique active-job index, retry and stale lease recovery | Source reviewed; no concurrency/load validation |
| Frontend | Next.js routes and client providers, wallet connect and SIWS session context | Static source review only; production build not run |
| CI | .github/workflows/ci.yml | No successful runner execution |

## CI and command validation

| Check | Result | Evidence |
|---|---|---|
| npm ci | BLOCKED | No lockfile exists; npm execution unavailable |
| TypeScript | BLOCKED | No runner step executed |
| ESLint | BLOCKED | No runner step executed |
| Unit tests | BLOCKED | Tests added; no runner step executed |
| Integration tests | BLOCKED | No controlled Neon test database available |
| Migration verification | BLOCKED | No live Neon credentials |
| Production build | BLOCKED | No runner step executed |
| Dependency audit / dead-code scan | BLOCKED | Dependency graph not installed |
| Real backfill / Helius-Solscan reconciliation | BLOCKED | Provider and database credentials not available |

## Highest-priority remaining work

1. Produce a genuine npm lockfile in an environment with npm registry access and move CI to npm ci.
2. Get a GitHub Actions runner to allocate, then execute typecheck, lint, all tests and production build.
3. Apply and verify Neon migrations 0001 and 0002 against the intended project after a backup/recovery plan.
4. If historical Supabase records exist, run the guarded one-time import into an empty Neon schema and verify counts/foreign keys.
5. Run a full, reanudable Helius backfill and audit, then independently compare representative transactions against Helius/Solscan evidence.
6. Build a defensible portfolio-equity/capital-flow history before enabling drawdown-based reputation scoring.
7. Implement explicit multi-leg parsing and linked-wallet basis carryover only with transaction/ownership evidence.
8. Execute dependency-aware unused-code and dependency scans; delete only files that are proven unused and covered by tests.

**Audit conclusion:** the branch is materially closer to a single Neon architecture and has targeted safeguards for partial valuation, FIFO replay and raw-amount precision. It is not certified stable or production-ready because its most important external and automated validation gates remain blocked.
