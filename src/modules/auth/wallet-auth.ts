import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSignInMessage } from "@solana/wallet-standard-util";
import type { AppSolanaClient } from "@/lib/solana/client";

// Derived from Solana Foundation's community/supabase-auth wallet-auth.ts
// (MIT; upstream commit f4db6e9e48f07d09ae03b90ab11d53269015f752).
// Adapted for Trader Arena; see THIRD_PARTY_NOTICES.md.

type SupabaseAuth = SupabaseClient["auth"];
const pendingAuth = new WeakMap<SupabaseAuth, Promise<void>>();

function serializeAuth<T>(auth: SupabaseAuth, operation: () => Promise<T>): Promise<T> {
  const result = (pendingAuth.get(auth) ?? Promise.resolve()).then(operation);
  pendingAuth.set(
    auth,
    result.then(() => undefined, () => undefined),
  );
  return result;
}

export function matchesWallet(user: User | null, address: string | undefined): boolean {
  if (!address) return false;
  return Boolean(
    user?.identities?.some((identity) => {
      const claims = identity.identity_data?.custom_claims;
      return identity.provider === "web3" && claims?.chain === "solana" && claims.address === address;
    }),
  );
}

export async function signInWithWallet(
  auth: SupabaseAuth,
  client: AppSolanaClient,
  signal: AbortSignal,
) {
  const connected = client.wallet.getState().connected;
  if (!connected) throw new Error("Connect a wallet first.");

  const assertCurrent = () => {
    signal.throwIfAborted();
    if (client.wallet.getState().connected !== connected) {
      throw new Error("Wallet changed. Please sign in again.");
    }
  };

  assertCurrent();
  return serializeAuth(auth, async () => {
    assertCurrent();
    const message = createSignInMessage({
      domain: window.location.host,
      address: connected.account.address,
      statement: "Sign this message to authenticate with Trader Arena. No transaction will be sent.",
      uri: window.location.href,
      version: "1",
      nonce: crypto.randomUUID().replaceAll("-", ""),
      issuedAt: new Date().toISOString(),
    });

    const signature = await new Promise<Uint8Array>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      Promise.resolve()
        .then(() => {
          assertCurrent();
          return client.wallet.signMessage(message);
        })
        .then(
          (value) => {
            signal.removeEventListener("abort", onAbort);
            resolve(value);
          },
          (error) => {
            signal.removeEventListener("abort", onAbort);
            reject(error);
          },
        );
    });

    assertCurrent();
    const result = await auth.signInWithWeb3({
      chain: "solana",
      message: new TextDecoder().decode(message),
      signature: new Uint8Array(signature),
    });

    try {
      assertCurrent();
    } catch (error) {
      const { error: cleanupError } = await auth.signOut({ scope: "local" });
      if (cleanupError) throw cleanupError;
      throw error;
    }
    if (result.error) throw result.error;
    return result.data;
  });
}
