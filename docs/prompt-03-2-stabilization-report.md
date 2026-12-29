# Prompt 03.2 — Codebase stabilization report

**Overall status: PARTIALLY COMPLETED**  
**Decision: DO NOT MERGE / DO NOT ADVANCE TO Prompt 04 YET.**

The complete Prompt 03.2 instruction was received and reviewed. Work was made directly on the most advanced existing branch, feat/accounting-ops-verification, rather than creating a parallel branch from stale main.

## Repository and GitHub state

- Repository: coki101/Trader-Arena
- Default branch: main
- main head at audit: 5bfa2c04989dfa61bb85f0e65c52f414b0e6090e
- Work branch: feat/accounting-ops-verification
- PR: #1 — https://github.com/coki101/Trader-Arena/pull/1
- PR #1 remains OPEN and UNMERGED.
- At initial comparison, work branch was 142 commits ahead and 0 behind main.
- Current change set is published to the work branch; main was not modified.
- Latest branch head at this report update: ded3a1162116b002eb15ec1622bfcc5cfe1a27ef.

## Architecture

### Database

Neon PostgreSQL is the target runtime database in the work branch. Runtime SQL uses the centralized server-only module src/lib/db/neon.ts, with pooled DATABASE_URL; migrations use direct DATABASE_URL_UNPOOLED.

The application branch contains:
- db/migrations/0001_neon_baseline.sql
- db/migrations/0002_accounting_replay_index.sql
- scripts/migrate-neon.mjs
- scripts/accounting-ops.mjs

These files and scripts are committed but **have not been applied or verified against the live Neon project**.

### Supabase

No Supabase runtime client or Supabase database dependency remains in the reviewed Neon branch. The only Supabase-related utility retained is scripts/import-supabase-data-to-neon.sh, which is a one-time historical public-schema data importer. Its preflight now refuses to run if any public application table other than the schema migration ledger contains data.

The default main branch still contains the previous Supabase implementation until PR #1 is merged. Do not deploy the Neon application from main yet.

### Authentication

Neon is not treated as an identity provider. The branch implements server-side SIWS challenge issuance, Ed25519 signature verification, nonce consumption and opaque HttpOnly sessions whose SHA-256 token hashes are persisted in Neon.

Source paths inspected: /api/auth/challenge, /api/auth/verify, /api/auth/session, /api/auth/signout, src/modules/auth/wallet-auth.ts, src/components/providers/auth-provider.tsx.

Authentication behavior is not declared fully verified: login, wallet linking, session expiry, logout and cross-user authorization still require executed integration/end-to-end tests.

## Errors corrected and code changes

### Accounting and valuation

1. A partial price response could expose the sum of only priced assets as the portfolio total. Totals and unrealized PnL are now exposed only for complete valuations. Partial/unavailable attempts preserve a prior complete total with its original capture timestamp; otherwise totals stay null.
2. Missing DEX Screener prices no longer clear the last valid position mark.
3. Valuation writes for position marks, token metadata, token-price observations and the portfolio snapshot remain batched inside one Neon transaction.
4. FIFO lot consumption uses per-mint cursors rather than repeated Array.shift().
5. FIFO no longer calls a realized-PnL-only curve portfolio drawdown. It reports drawdown as unavailable until a complete equity/capital-flow series exists.
6. Reputation model version is now 2026-12-29-v3; it withholds score/eligibility if portfolio-equity drawdown is unavailable.

### Solana parsing and precision

The pinned Blixtrade parser exposes tokenAmount and quoteAmount as JavaScript number and internally calculates token balance deltas via Number(...). The ingestion adapter now uses the parser only to classify candidate event type/mint/quote, then reconstructs supported token and quote amounts from Helius raw integer token-balance amounts and decimals, plus integer lamport balances/fees for SOL quotes.

Raw balance inconsistencies fail closed. Transactions that change more than one non-quote token mint remain unsupported; full instruction-level decomposition of all multi-leg routes and same-mint multi-operation transactions is not implemented. Cross-wallet acquisition-basis transfer remains unsupported.

### Database and operations

- Replay uses one deterministic bounded read of up to 50,001 rows, with 50,000 as the replay ceiling and the additional row as a truncation sentinel.
- Migration script verify mode no longer creates the schema_migrations table merely by checking; verify-only behavior is read-only apart from advisory-lock acquisition/release.
- Legacy import preflight checks all public application tables for existing data, instead of checking only profiles and tracked wallets.
- CI no longer cancels an in-progress run solely because another run for the same ref starts. This reduces cancellation risk but does not explain or fix the observed runner-allocation failure.

## Files modified/added in this stabilization update

- src/modules/accounting/valuation.ts
- tests/valuation.test.ts
- src/modules/accounting/fifo.ts
- tests/fifo.test.ts
- src/modules/reputation/score.ts
- tests/reputation.test.ts
- src/modules/ingestion/sync-wallet.ts
- src/modules/ingestion/balance-deltas.ts (new)
- tests/balance-deltas.test.ts (new)
- scripts/migrate-neon.mjs
- .github/workflows/ci.yml
- scripts/import-supabase-data-to-neon.sh
- docs/accounting-limitations.md
- docs/accounting-methodology.md
- docs/data-ingestion.md
- docs/codebase-audit.md (new)
- docs/code-cleanup-report.md (new)
- docs/prompt-03-2-stabilization-report.md

## Code deleted

The Neon branch removes the Supabase runtime clients:
- src/lib/supabase/admin.ts
- src/lib/supabase/browser.ts

It also removes the old supabase/migrations/202612290001_initial_schema.sql through supabase/migrations/202612290008_decimal_fifo_realized_matches.sql from the proposed application branch, replacing them with a consolidated Neon baseline plus the replay index migration. The old files remain in Git history and the current main branch until review/merge.

No other source file was deleted during this stabilization pass without a dependency-aware unused-code scan and successful regression suite. The code cleanup report explains why.

## Validations

| Check | Result | Evidence / notes |
|---|---|---|
| Neon architecture in work branch | PASS (source review) | Central Neon runtime module and Neon migrations/scripts present |
| Supabase runtime client removed from work branch | PASS (tree review) | No runtime client files or dependency in branch |
| Authentication regression | BLOCKED | No end-to-end run |
| Migration runner source checks | PASS (source review) | Verify-only avoids ledger creation |
| Live Neon connection/schema | BLOCKED | No live DB credentials or execution |
| Legacy data import | BLOCKED | No source/target DB credentials; script is guarded |
| Real wallet backfill | BLOCKED | No live Neon/Helius credentials |
| Helius/Solscan independent reconciliation | BLOCKED | No provider credentials or real test sample |
| Raw precision tests | ADDED / NOT RUN | tests/balance-deltas.test.ts |
| FIFO tests | ADDED / NOT RUN | tests/fifo.test.ts |
| Valuation tests | ADDED / NOT RUN | tests/valuation.test.ts |
| Reputation tests | ADDED / NOT RUN | tests/reputation.test.ts |
| TypeScript | BLOCKED | CI did not allocate a runner |
| ESLint | BLOCKED | CI did not allocate a runner |
| Unit tests | BLOCKED | No test step executed |
| Integration tests | BLOCKED | No controlled Neon test database |
| Production build | BLOCKED | No build step executed |
| npm lockfile / npm ci | BLOCKED | No real lockfile; do not fabricate one |
| Dead-code/dependency scan | BLOCKED | Dependency graph unavailable |
| EXPLAIN ANALYZE / measured DB performance | BLOCKED | No representative live/test data |
| Security end-to-end review | BLOCKED | Source review only; no runtime validation |

### CI evidence

Main CI runs 52618881009, 52619272898 and 52619613251 failed before runner allocation; run 52618881009 was retried once and the retry failed the same way. All inspected jobs report runner_id = 0, an empty runner name and no executable steps/logs. To isolate the cause, a temporary separate workflow with only a single echo step and runs-on ubuntu-latest was added and triggered by push. Run 52619169158 failed identically with runner_id = 0, runner_name empty, ubuntu-latest label and steps = []. The temporary probe workflow was removed after the diagnostic. This demonstrates that the failure is not caused by the Trader Arena CI commands or their workflow file. The specific GitHub Actions runner-provisioning or account-level cause remains unknown; inspect run annotations through GitHub UI/support if available. No typecheck, lint, unit test, integration test or production build has run.

## Database, data and backfill

- Neon migration 0001 and migration 0002: **not applied to live Neon**.
- Existing records from Supabase: **not imported**.
- Helius historical backfill: **not run**.
- Reconciliation against Helius/Solscan: **not run**.
- No production data was written or deleted during this GitHub source update.

## Acceptance assessment

| Area | State | Reason |
|---|---|---|
| Neon architecture | PARTIAL | Consolidated in branch; not merged or connected to live Neon |
| Supabase persistence removal | PARTIAL | Removed in work branch; default main still has legacy runtime |
| Authentication | PARTIAL | SIWS source implemented; end-to-end tests not run |
| Branch consolidation | PARTIAL | Correct branch selected and kept PR open; not merged |
| Migrations | PARTIAL | Single Neon migration path present; live apply/verify blocked |
| Neon connectivity | BLOCKED | Credentials/runtime unavailable |
| Import/backfill | BLOCKED | No live database/provider credentials |
| Parser precision | PARTIAL | Persisted values rebuilt from raw Helius balances; parser classification and complex routes remain limited |
| Multi-leg swaps | BLOCKED / PARTIAL | Unsupported cases are fail-closed; complete decomposition not built |
| Cross-wallet basis | BLOCKED | No proven wallet ownership/basis transfer model |
| Drawdown | BLOCKED | Correctly unavailable; requires equity history and capital-flow accounting |
| Code cleanup | PARTIAL | Supabase runtime/migrations removed in branch; broader static dead-code scan not run |
| CI and tests | BLOCKED | Runner has not executed steps |
| Production build/deploy | BLOCKED | No successful build/deployment validation |

## Preparation for the next prompt

1. **¿Está consolidada la arquitectura Neon?** PARCIALMENTE — en la rama de trabajo sí; falta merge controlado y conexión/verificación del proyecto Neon.
2. **¿Se han eliminado las dependencias obsoletas?** PARCIALMENTE — se retiró Supabase runtime del branch; el importador histórico sigue por necesidad y main conserva la implementación anterior hasta el merge.
3. **¿Se ha depurado el código?** PARCIALMENTE — se corrigieron defectos localizados; un análisis completo de código muerto/dependencias no se ejecutó.
4. **¿Se ha optimizado el rendimiento?** PARCIALMENTE — se redujeron round-trips de valoración/replay y se eliminó Array.shift del FIFO; no existen benchmarks ni EXPLAIN ANALYZE.
5. **¿Se han ejecutado correctamente los tests?** NO — hay regresiones añadidas, pero CI no inició sus pasos y no hay ejecución local.
6. **¿Se puede desplegar la aplicación sin errores conocidos?** NO — no se ha verificado build, auth E2E, conexión Neon ni backfill.
7. **¿Está el motor contable suficientemente validado para alimentar los módulos posteriores?** NO — aún faltan validación live, cobertura multileg, transferencias entre wallets y drawdown de equity. Mantener el gate de reputación cerrado es deliberado.

**Conclusión:** Prompt 03.2 queda **PARTIALLY COMPLETED**. No avanzar a Prompt 04 ni fusionar PR #1 hasta superar los bloqueos descritos.
