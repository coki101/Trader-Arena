# Deployment

## Required services

- Node.js 22 runtime.
- Supabase project with Auth Web3 configured for Solana.
- Helius API access with getTransactionsForAddress RPC enabled.
- Birdeye API access for historical USD price marks (required for comparable SOL-quoted PnL and Alpha Call resolution).
- Vercel or another Next.js host with scheduled invocation support.

## Local setup

1. Clone the repository.
2. Install Node.js 22 or newer.
3. Copy .env.example to .env.local.
4. Fill the Supabase public URL and anon key, service role key, Helius key, Birdeye key and CRON_SECRET.
5. Apply SQL migrations in supabase/migrations to a new Supabase project.
6. In Supabase Auth, enable Web3 authentication for Solana and configure allowed site URLs/redirect origins for local and production domains.
7. Run npm install, npm run dev.

## Production environment variables

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY
- HELIUS_API_KEY
- BIRDEYE_API_KEY
- CRON_SECRET
- NEXT_PUBLIC_APP_URL

Only the first two are public. Keep every other value in server-only host configuration.

## Vercel

1. Import coki101/Trader-Arena.
2. Set Node.js runtime to 22.
3. Configure all environment variables for Preview and Production as appropriate.
4. Deploy the application.
5. Configure the cron secret in project environment. The configured cron schedule is defined in vercel.json and invokes /api/jobs/sync every five minutes. Confirm that the selected hosting plan permits this frequency; otherwise use an external scheduler to call the same authenticated endpoint.
6. Check /api/health for presence of required configuration flags. This endpoint explicitly does not confirm that provider credentials work.
7. Verify a wallet connection, Supabase signature login, wallet track flow, a live Helius page, Birdeye historical prices, scheduled job recovery and call resolution in Preview before enabling production.

## Manual cron test

Send GET /api/jobs/sync with Authorization: Bearer <CRON_SECRET>. Requests without the matching secret return 401.

## Operational checklist

- Confirm migration and RLS policy execution in Supabase.
- Confirm Web3 Solana sign-in allowed origins.
- Confirm Helius method access and history pagination for real sample wallets.
- Confirm Birdeye historical price responses and pricing limits.
- Inspect logs for retries, 429s, unknown quotes and partial histories.
- Verify that incomplete coverage wallets do not appear in the leaderboard.
- Keep a staging Supabase project and separate API credentials.
- Configure backups, alerts and key rotation.

A live database, production deployment and real wallet sync have not yet been performed as part of this repository-writing session.
