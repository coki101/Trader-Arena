# Security

## Wallet authentication

Trader Arena uses server-verified Sign-In With Solana (SIWS). The server creates a short-lived, single-use challenge bound to the configured application domain and URI. The connected wallet signs that message; the server verifies the Ed25519 signature using the Solana public key. No Solana transaction is submitted.

Trader Arena must never ask for, store or transmit seed phrases or private keys. It does not custody assets, sign trades or perform copy trading.

## Secrets

- Neon pooled and direct database URLs are server-only.
- Helius, Birdeye and Solscan Pro API keys are server-only.
- CRON_SECRET is server-only.
- The SIWS session cookie is HttpOnly, SameSite=Lax and Secure in production.
- Neon stores only a SHA-256 hash of the raw session token.
- Never commit .env.local or production secrets.

## API authorization and database isolation

- Browser code never connects directly to Neon.
- All SQL executes inside server-only application modules.
- Public reads explicitly scope tracked wallets to is_public = true.
- User-scoped writes include the authenticated profile ID in SQL conditions or transactions.
- Battle participation checks that the wallet address is linked to the authenticated profile.
- Cron execution requires a constant-time compared bearer secret.
- The Neon baseline does not rely on Supabase RLS roles or Supabase's service-role bypass. Do not add a browser-facing database credential or public SQL endpoint.

## Data handling

A public wallet address may be tracked without ownership proof. Do not infer a real-world identity from a wallet. Wallet labels are user-supplied metadata, not verified identity claims. Do not expose private watchlists or notifications.

## Current gaps before production

- Rate limiting is still needed for SIWS challenge/verify, wallet tracking, public listing routes and provider use.
- Consider a CSRF double-submit token or strict Origin/Referer validation for all cookie-authenticated write endpoints.
- Session revocation for wallet disconnect is implemented through sign-out; account-wide session/device management is not yet implemented.
- Duplicate connected-wallet records imported from legacy accounts must be resolved before those wallets can authenticate.
- Cron queue locking, stale-job recovery and Neon connection limits must be tested under concurrent workers.
- Input schemas exist for the main write routes, but audit-log coverage and abuse monitoring are incomplete.
- Wallet-address validation currently checks base58 syntax/length; it should use canonical Solana public-key validation.
- Provider payload size, token metadata sanitization and external API limits need monitoring.
- The Neon migration and production connection have not yet been verified against a live Neon project.

## Incident readiness

Before production launch, add log redaction, alerting, credential rotation procedure, account deletion workflow, data-retention policy, Neon backup/restore test and a security review. No wallet secret or raw session cookie should ever appear in logs.
