import { env } from "@/env";

export type HeliusTransaction = {
  signature?: string;
  slot?: number;
  blockTime?: number | null;
  transaction?: {
    signatures?: string[];
    message?: { accountKeys?: Array<string | { pubkey: string }> };
  };
  meta?: {
    err?: unknown;
    fee?: number;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: unknown[];
    postTokenBalances?: unknown[];
  };
  [key: string]: unknown;
};

export function isSuccessfulHeliusTransaction(tx: HeliusTransaction): boolean {
  return tx.meta !== undefined && tx.meta.err == null;
}

export type HeliusHistoryPage = {
  data: HeliusTransaction[];
  paginationToken: string | null;
};

export async function fetchWalletHistory(
  address: string,
  paginationToken?: string | null,
  sortOrder: "asc" | "desc" = "asc",
): Promise<HeliusHistoryPage> {
  if (!env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY is not configured.");

  const options: Record<string, unknown> = {
    limit: 100,
    sortOrder,
    transactionDetails: "full",
    filters: {
      status: "any",
      tokenAccounts: "balanceChanged",
    },
  };
  if (paginationToken) options.paginationToken = paginationToken;

  const response = await fetch(
    `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(env.HELIUS_API_KEY)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "trader-arena-history",
        method: "getTransactionsForAddress",
        params: [address, options],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    },
  );

  if (!response.ok) throw new Error(`Helius returned HTTP ${response.status}.`);
  const payload = await response.json() as {
    result?: { data?: HeliusTransaction[]; paginationToken?: string | null };
    error?: { code?: number; message?: string };
  };
  if (payload.error) {
    throw new Error(`Helius RPC ${payload.error.code ?? ""}: ${payload.error.message ?? "request failed"}`);
  }

  const data = payload.result?.data;
  if (!Array.isArray(data)) throw new Error("Helius returned an unexpected history payload.");
  return {
    data,
    paginationToken: payload.result?.paginationToken ?? null,
  };
}
