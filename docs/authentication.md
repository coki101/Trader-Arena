# Authentication

## Flow

1. The browser discovers and connects a Wallet Standard wallet (Phantom, Solflare or another compatible wallet).
2. The browser requests a challenge from POST /api/auth/challenge.
3. The server creates a Sign-In With Solana style message with the application domain, URI, issue time and a cryptographically random nonce. The exact message is stored in Neon with a five-minute expiry.
4. The wallet signs the message. No transaction is submitted and no private key leaves the wallet.
5. The browser sends the exact message and signature to POST /api/auth/verify.
6. The server loads the unexpired, unused challenge, verifies the Ed25519 signature against the wallet public key, then consumes the nonce and creates/loads the profile inside one database transaction.
7. The server creates a random opaque session token. Only its SHA-256 hash is stored in Neon; the raw value is set in an HttpOnly, SameSite=Lax cookie.
8. The UI reads GET /api/auth/session and only treats the session as the active user when its wallet address matches the currently connected wallet.

## Replay and expiry

- Every challenge uses a new cryptographically random nonce.
- The exact signed message is stored server-side and must match exactly during verification.
- Challenges expire after five minutes and are consumed once under a transaction. Concurrent/replayed verification attempts fail.
- Challenge and verify endpoints restrict browser Origin to NEXT_PUBLIC_APP_URL.
- Do not replace this flow with client-side signature comparison or a reusable static message.

## Session and authorization

- Browser session state is read from the Neon-backed /api/auth/session endpoint.
- API routes call getRequestUser(), which hashes the opaque cookie and looks up a non-expired session in Neon.
- The server can also accept a bearer session token for trusted programmatic clients.
- Sessions expire after 30 days. Sign-out deletes the database session and clears the cookie.
- Public wallet profiles and public activity can be explored without signing in.
- Tracking/watchlist writes require a verified account. Tracking a public wallet does not assert that the user owns it.
- Battle entry additionally requires the wallet address to be linked to the active profile.
- If a legacy wallet is linked to multiple imported profiles, login is rejected until those duplicate associations are manually reconciled.

## Configuration

Set NEXT_PUBLIC_APP_URL to the exact public application origin. Configure DATABASE_URL and DATABASE_URL_UNPOOLED for Neon, and CRON_SECRET for the worker endpoint.

The browser receives no Neon connection string, Neon API key or direct database role.
