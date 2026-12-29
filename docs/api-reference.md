# API reference

All handlers are Next.js App Router route handlers. JSON errors use an error field. Authenticated calls expect Authorization: Bearer <Supabase access token>.

| Method | Path | Auth | Function |
|---|---|---|---|
| GET | /api/health | Public | Shows presence of configuration values, not verified provider connectivity |
| POST | /api/wallets/track | Supabase user | Registers public address, adds watchlist and queues history |
| GET | /api/wallets | Supabase user | Lists the caller's watchlist |
| GET | /api/wallets/:address | Public | Public wallet summary, metrics, open positions, realized lot-to-sale matches and recent normalized activity |
| GET | /api/traders | Public | Trader metric directory |
| GET | /api/leaderboard | Public | Qualified, history-complete, coverage-gated ranking |
| GET | /api/calls | Public | Recent public Alpha Calls and resolution data |
| POST | /api/calls | Supabase user | Publish immutable LONG/SHORT prediction |
| GET | /api/calls/:id | Public | Alpha Call detail and result |
| GET | /api/battles | Public | List battles and participants |
| POST | /api/battles | Supabase user | Create a time-boxed battle |
| POST | /api/battles/:id/join | Supabase user + verified wallet | Join using the caller's connected wallet |
| GET | /api/jobs/sync | Cron secret | Claim/execute bounded ingestion work and resolve expired calls |

## Request examples

Track a wallet:

POST /api/wallets/track
Authorization: Bearer <access-token>
Content-Type: application/json

{
  "address": "base58-address",
  "label": "Momentum trader"
}

Publish a call:

POST /api/calls
Authorization: Bearer <access-token>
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
Authorization: Bearer <access-token>
Content-Type: application/json

{
  "title": "Solana Weekly",
  "period": "weekly",
  "startsAt": "2027-01-04T00:00:00.000Z",
  "endsAt": "2027-01-11T00:00:00.000Z"
}

## Pagination and rate limiting

The current public listing endpoints have fixed server-side limits (typically 50 rows); cursor pagination is not yet exposed. Application-level per-user/IP rate limiting has not yet been implemented. Add it before public production exposure, especially for wallet tracking, provider-backed calls and cron routes.

## Not implemented yet

- Authentication nonce/verify route endpoints are provided by Supabase Web3 Auth; the client calls Supabase directly.
- Trader metrics history and transaction history pagination.
- Social feed, follow/unfollow, comments/reactions and notification mutation endpoints.
- Battle result calculation and leaderboard.
- Alpha Call cancellation or metadata-edit routes.


## Portfolio accounting additions

- `GET /api/wallets/{address}`: public wallet accounting metrics, open positions, latest 100 realized FIFO lot-to-sale matches, recent normalized activity, latest portfolio snapshot, daily realized-PnL history, token metadata and latest reconciliation warnings.
- `POST /api/wallets/{address}/sync`: authenticated request to enqueue a historical backfill or incremental wallet refresh. Existing active jobs are reused; duplicate queue inserts are rejected by the database's partial unique index.
