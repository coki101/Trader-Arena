# Authentication

## Flow

1. The browser discovers and connects a Wallet Standard wallet (Phantom, Solflare or another compatible wallet).
2. The client creates a Sign-In With Solana style message with domain, URI, issue time and a cryptographically random nonce.
3. The wallet signs the message. No transaction is submitted and no private key leaves the wallet.
4. The client submits the message and signature to Supabase Web3 Auth using the Solana chain identifier.
5. Supabase verifies the signature and creates the auth session. The server verifies bearer tokens with Supabase `auth.getUser(token)`; it does not trust a decoded JWT alone.
6. The UI only treats the session as the active user when its Web3 identity address matches the currently connected wallet.

## Replay and expiry

- Each sign-in attempt uses a new nonce generated with `crypto.randomUUID()`.
- The message includes `issuedAt`, domain and URI; Supabase Web3 Auth validates the signed message according to its SIWS implementation and session rules.
- Trader Arena delegates challenge validation and replay protection to Supabase Web3 Auth. It does not maintain a second nonce database or custom verification endpoint.
- Do not replace this flow with client-side signature comparison or a reusable static message.

## Session and authorization

- Browser session state is read from Supabase and subscribed to auth changes.
- API routes call `getRequestUser()`, which verifies the bearer token through Supabase.
- The admin client is used only after request authentication in user-scoped write handlers; every query must still include the verified user ID or explicit public-wallet authorization condition.
- Public wallet profiles and public activity can be explored without signing in.
- Tracking/watchlist writes require a verified account. Tracking a public wallet does not assert that the user owns it.
- Wallet ownership claims must use a separate signed proof and must never be inferred from merely adding an address to a watchlist.

## Configuration

Enable Solana/Web3 authentication in the Supabase project and configure the allowed site URL and redirect URLs to match `NEXT_PUBLIC_APP_URL`.

Required browser values: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Required server value: `SUPABASE_SERVICE_ROLE_KEY`.

Never expose the service-role key or provider keys to browser code.
