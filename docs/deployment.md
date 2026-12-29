# Deployment

## Required services

- Node.js 22 runtime.
- Neon PostgreSQL.
- Helius API access with getTransactionsForAddress enabled.
- Birdeye API access for historical USD price marks.
- Vercel or another Next.js host with scheduled invocation support.
- Optional Solscan Pro API key for automated explorer comparison.

## Local setup

1. Clone the repository and install Node.js 22+.
2. Copy .env.example to .env.local.
3. Configure the Neon pooled DATABASE_URL and direct DATABASE_URL_UNPOOLED.
4. Configure Helius, Birdeye, CRON_SECRET and NEXT_PUBLIC_APP_URL.
5. Run npm run db:push and npm run db:verify.
6. If migrating an existing Trader Arena database, follow the one-time transfer steps in development-setup.md.
7. Run npm install, then npm run dev.

## Production environment variables

Required:
- DATABASE_URL — Neon pooled connection string for runtime traffic.
- DATABASE_URL_UNPOOLED — direct Neon connection string for migration jobs.
- HELIUS_API_KEY
- BIRDEYE_API_KEY
- CRON_SECRET
- NEXT_PUBLIC_APP_URL

Optional: SOLSCAN_API_KEY.

Keep both Neon URLs and all provider/cron keys in server-only host configuration. Do not expose them with a NEXT_PUBLIC_ prefix.

## Vercel

1. Import coki101/Trader-Arena.
2. Set Node.js runtime to 22.
3. Configure the environment variables for Preview and Production.
4. Deploy the application.
5. Apply schema migrations from a controlled deployment step using DATABASE_URL_UNPOOLED and npm run db:push.
6. Configure the cron schedule in vercel.json, which invokes /api/jobs/sync. Confirm that the selected hosting plan permits the configured frequency; otherwise use an external scheduler to call the same authenticated endpoint.
7. Check /api/health for configuration presence, then perform a real database query and SIWS login in Preview.
8. Verify a live Helius page, Birdeye historical prices, scheduled job recovery and Alpha Call resolution before production.

## Manual cron test

Send GET /api/jobs/sync with Authorization: Bearer <CRON_SECRET>. Requests without the matching secret return 401.

## Operational checklist

- Confirm Neon migrations and the schema_migrations ledger.
- Confirm Neon backups / point-in-time recovery settings.
- Verify SIWS challenge expiry, one-time nonce consumption and session cookie behaviour.
- Confirm Helius method access and history pagination for real sample wallets.
- Confirm Birdeye historical price responses and pricing limits.
- Inspect logs for retries, 429s, unknown quotes and partial histories.
- Verify that incomplete coverage wallets do not appear in the leaderboard.
- Keep production and preview databases / API credentials separate.
- Rotate database and provider credentials; never log raw session cookies.

A live database migration, production deployment and real wallet sync have not yet been performed as part of this repository-writing session.
