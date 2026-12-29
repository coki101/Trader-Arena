import type { AppSolanaClient } from "@/lib/solana/client";

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function parseResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? "Wallet authentication request failed.");
  return data;
}

export function matchesWallet(user: { wallet_address: string } | null, address: string | undefined): boolean {
  return Boolean(user && address && user.wallet_address === address);
}

export async function signInWithWallet(
  client: AppSolanaClient,
  signal: AbortSignal,
) {
  const connected = client.wallet.getState().connected;
  if (!connected) throw new Error("Connect a wallet first.");
  const address = connected.account.address.toString();

  const assertCurrent = () => {
    signal.throwIfAborted();
    if (client.wallet.getState().connected?.account.address.toString() !== address) {
      throw new Error("Wallet changed. Please sign in again.");
    }
  };

  assertCurrent();
  const challengeResponse = await fetch("/api/auth/challenge", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address }),
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const challenge = await parseResponse<{ message: string }>(challengeResponse);
  assertCurrent();

  const signature = await client.wallet.signMessage(new TextEncoder().encode(challenge.message));
  assertCurrent();

  const verifyResponse = await fetch("/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message: challenge.message, signature: encodeBase64(signature) }),
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const result = await parseResponse<{ user: { id: string; wallet_address: string } }>(verifyResponse);
  assertCurrent();
  return result.user;
}
