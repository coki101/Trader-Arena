# API reference

All handlers are Next.js App Router route handlers. JSON errors use an error field. Authenticated browser calls use the ta_session HttpOnly cookie established by SIWS. Trusted programmatic clients may use Authorization: Bearer <opaque Trader Arena session token>; this is not a Supabase access token.

| Method | Path | Auth | Function |
|---|---|---|---|
| POST | /api/auth/challenge | Same-origin | Issue a short-lived SIWS challenge for a wallet |
| POST | /api/auth/verify | Same-origin | Verify Ed25519 signature, consume nonce and create Neon-backed session |
| GET | /api/auth/session | Session cookie | Return current authenticated profile if it matches the connected wallet |
| POST | /api/auth/signout | Same-origin session | Revoke the current Neon-backed session |
| GET | /api/health | Public | Shows presence of configuration values, not verified provider connectivity |
| POST | /api/wallets/track | Verified user | Registers public address, adds watchlist and queues history |
| GET | /api/wallets | Verified user | Lists the caller's watchlist |
| GET | /api/wallets/:address | Public | Public wallet summary, metrics, open positions, realized lot-to-sale matches and recent normalized activity |
| POST | /api/wallets/:address/sync | Verified user | Enqueue historical backfill or incremental refresh |
| GET | /api/traders | Public | Trader metric directory |
| GET | /api/leaderboard | Public | Qualified, history-complete, coverage-gated ranking |
| GET | /api/calls | Public | Recent public Alpha Calls and resolution data |
| POST | /api/calls | Verified user | Publish immutable LONG/SHORT prediction |
| GET | /api/calls/:id | Public | Alpha Call detail and result |
| GET | /api/battles | Public | List battles and participants |
| POST | /api/battles | Verified user | Create a time-boxed battle |
| POST | /api/battles/:id/join | Verified user + linked wallet | Join using a wallet linked to the caller's profile |
| GET | /api/jobs/sync | Cron secret | Claim/execute bounded ingestion work and resolve expired calls |

## SIWS authentication

The browser connects a Wallet Standard wallet and signs the exact message returned by POST /api/auth/challenge. The message includes the configured application domain, nonce, issued-at time and five-minute expiry. POST /api/auth/verify verifies the Ed25519 signature server-side and consumes the nonce atomically.

The server returns the profile and sets an HttpOnly, SameSite=Lax cookie. The browser does not receive a database credential or a long-lived bearer token. A wallet signature is never reused as an API session token.

## Request examples

Track a wallet (same-origin browser session cookie is sent automatically):

POST /api/wallets/track
Content-Type: application/json

{
  "address": "base58-address",
  "label": "Momentum trader"
}

Publish a call:

POST /api/calls
Content-Type: application/json

{
  "mint": "base58-token-mint",
  "direction": "long",
  "entryPriceUsd": 0.00001,
  "timeframe": "24h",
  "expiresAt": "2026-12-30T12:00:00.000Z"
}

Create a battle:

POST /api/battles
Content-Type: application/json

{
  "title": "Solana Weekly",
  "period": "weekly",
  "startsAt": "2027-01-04T00:00:00.000Z",
  "endsAt": "2027-01-11T00:00:00.000Z"
}

## Pagination and rate limiting

The current public listing endpoints have fixed server-side limits (typically 50 rows); cursor pagination is not yet exposed. Application-level per-user/IP rate limiting has not yet been implemented. Add it before public production exposure, especially for SIWS challenge/verify, wallet tracking, provider-backed calls and cron routes.

## Not implemented yet

- Trader metrics history and transaction history pagination.
- Social feed, follow/unfollow, comments/reactions and notification mutation endpoints.
- Battle result calculation and leaderboard.
- Alpha Call cancellation or metadata-edit routes.

## Portfolio accounting

- GET /api/wallets/{address}: public wallet accounting metrics, open positions, latest 100 realized FIFO lot-to-sale matches, recent normalized activity, latest portfolio snapshot, daily realized-PnL history, token metadata and latest reconciliation warnings.
- POST /api/wallets/{address}/sync: authenticated request to enqueue a historical backfill or incremental wallet refresh. Existing active jobs are reused; duplicate queue inserts are rejected by the database partial unique index.

## Persistence boundary

Every handler queries Neon through server-only modules. The browser never connects directly to Postgres. DATABASE_URL and DATABASE_URL_UNPOOLED must remain server-side.
