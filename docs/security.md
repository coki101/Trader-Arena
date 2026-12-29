# Security

## Wallet authentication

The frontend discovers Wallet Standard wallets through Solana Kit. The user signs an authentication message; no Solana transaction is submitted. The message includes the domain, URI, a random nonce and issue time. Supabase Web3 Auth verifies the signature and creates the auth session. The auth provider compares the Solana identity claim to the currently connected wallet address. A session is not treated as an authenticated wallet context if the connected address changes.

Trader Arena must never ask for, store or transmit seed phrases or private keys. It does not custody assets, sign trades or perform copy trading.

## Secrets

- Supabase anon key and URL are public client configuration.
- Supabase service role key is server-only.
- Helius and Birdeye API keys are server-only.
- CRON_SECRET is server-only.
- Browser Supabase client imports only src/env.public.ts. Server env validation and the admin client remain separate.
- Never commit .env.local or production secrets.

## API authorization

Authenticated routes verify the bearer token through Supabase auth.getUser before using the service-role client. Battle join additionally verifies that the address belongs to the user's connected_wallets row. Cron execution requires a constant-time compared bearer secret.

The Supabase service role bypasses RLS. All route handlers using it must explicitly scope their queries to the verified user or intentionally public data. Do not rely on RLS as the only authorization boundary for service-role operations.

## RLS

The migration enables RLS for all application tables. Owner-scoped operations are restricted by auth.uid(). Public chain history and public social entities are readable under explicit policies. Jobs, provider cursors and audit logs have no user-facing policies and are intended for service-role access only.

## Data handling

A public wallet address may be tracked without ownership proof. Do not infer a real-world identity from a wallet. Wallet labels are user-supplied metadata, not verified identity claims. Do not expose private watchlists or notifications.

## Current gaps before production

- Rate limiting is not yet implemented for wallet tracking, auth flows, public listing routes or provider use.
- Cron queue locking and stale-job recovery must be enabled before running multiple concurrent workers.
- Input schemas exist for the main write routes, but audit-log coverage and abuse monitoring are incomplete.
- Wallet-address validation currently checks base58 syntax/length; it should use canonical Solana public-key validation.
- Provider payload size, token metadata sanitization and external API limits need monitoring.
- The schema migration and RLS policies have not been tested against a staging Supabase project.

## Incident readiness

Before production launch, add log redaction, alerting, credential rotation procedure, account deletion workflow, data-retention policy, Supabase backup plan and a security review. No wallet secret should ever appear in logs.
