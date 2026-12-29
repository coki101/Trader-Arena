import { decimalAdd, decimalCompare, decimalDiv, decimalSub } from "@/lib/decimal";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

const QUOTE_MINTS = new Set([SOL_MINT, USDC_MINT, USDT_MINT]);

type WalletTokenBalance = {
  owner?: unknown;
  mint?: unknown;
  uiTokenAmount?: { amount?: unknown; decimals?: unknown };
};

export type TokenBalanceDelta = {
  rawDelta: bigint;
  decimals: number;
};

export type WalletBalanceDeltas = {
  deltas: Map<string, TokenBalanceDelta>;
  invalid: boolean;
};

type BalanceTransaction = {
  transaction?: { message?: { accountKeys?: Array<string | { pubkey?: string }> } };
  meta?: {
    preBalances?: unknown[];
    postBalances?: unknown[];
    fee?: unknown;
    preTokenBalances?: unknown[];
    postTokenBalances?: unknown[];
  };
};

type AggregateBalance = { amount: bigint; decimals: number } | null;

function aggregateBalances(entries: unknown[], walletAddress: string): {
  balances: Map<string, AggregateBalance>;
  invalid: boolean;
} {
  const balances = new Map<string, AggregateBalance>();
  let invalid = false;

  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as WalletTokenBalance;
    if (entry.owner !== walletAddress) continue;
    if (typeof entry.mint !== "string" || !entry.mint) {
      invalid = true;
      continue;
    }

    const rawAmount = entry.uiTokenAmount?.amount;
    const decimals = entry.uiTokenAmount?.decimals;
    if (typeof rawAmount !== "string" || !/^\d+$/.test(rawAmount) ||
        typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
      balances.set(entry.mint, null);
      invalid = true;
      continue;
    }

    const previous = balances.get(entry.mint);
    if (previous === null) continue;
    if (previous && previous.decimals !== decimals) {
      balances.set(entry.mint, null);
      invalid = true;
      continue;
    }

    balances.set(entry.mint, {
      amount: (previous?.amount ?? 0n) + BigInt(rawAmount),
      decimals,
    });
  }

  return { balances, invalid };
}

export function getWalletTokenBalanceDeltas(
  transaction: BalanceTransaction,
  walletAddress: string,
): WalletBalanceDeltas {
  const preEntries = transaction.meta?.preTokenBalances;
  const postEntries = transaction.meta?.postTokenBalances;
  if (!Array.isArray(preEntries) || !Array.isArray(postEntries)) {
    return { deltas: new Map(), invalid: true };
  }

  const before = aggregateBalances(preEntries, walletAddress);
  const after = aggregateBalances(postEntries, walletAddress);
  const invalidMints = new Set<string>();
  const deltas = new Map<string, TokenBalanceDelta>();

  for (const mint of new Set([...before.balances.keys(), ...after.balances.keys()])) {
    const pre = before.balances.get(mint);
    const post = after.balances.get(mint);
    if (pre === null || post === null) {
      invalidMints.add(mint);
      continue;
    }
    const decimals = post?.decimals ?? pre?.decimals;
    if (decimals === undefined) continue;
    if (pre && post && pre.decimals !== post.decimals) {
      invalidMints.add(mint);
      continue;
    }
    const rawDelta = (post?.amount ?? 0n) - (pre?.amount ?? 0n);
    if (rawDelta !== 0n) deltas.set(mint, { rawDelta, decimals });
  }

  return {
    deltas,
    invalid: before.invalid || after.invalid || invalidMints.size > 0,
  };
}

function quantityFromRaw(rawAmount: bigint, decimals: number): string {
  const absolute = rawAmount < 0n ? -rawAmount : rawAmount;
  return decimalDiv(absolute.toString(), (10n ** BigInt(decimals)).toString(), decimals);
}

export function hasUnsupportedMultiAssetChanges(balanceDeltas: WalletBalanceDeltas): boolean {
  const changedAssets = [...balanceDeltas.deltas.keys()].filter((mint) => !QUOTE_MINTS.has(mint));
  return changedAssets.length > 1;
}

export function exactTokenQuantity(
  balanceDeltas: WalletBalanceDeltas,
  mint: string,
  kind: string,
): string | null {
  const delta = balanceDeltas.deltas.get(mint);
  if (!delta || delta.rawDelta === 0n) return null;
  if ((kind === "buy" || kind === "transfer_in") && delta.rawDelta < 0n) return null;
  if ((kind === "sell" || kind === "transfer_out") && delta.rawDelta > 0n) return null;
  if (kind !== "buy" && kind !== "sell" && kind !== "transfer_in" && kind !== "transfer_out") return null;
  return quantityFromRaw(delta.rawDelta, delta.decimals);
}

function safeInteger(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return null;
}

function signedQuantity(delta: TokenBalanceDelta | undefined): string {
  if (!delta) return "0";
  const absolute = quantityFromRaw(delta.rawDelta, delta.decimals);
  return delta.rawDelta < 0n ? decimalSub("0", absolute) : absolute;
}

function nativeSolDelta(
  transaction: BalanceTransaction,
  walletAddress: string,
  balanceDeltas: WalletBalanceDeltas,
): string | null {
  const keys = transaction.transaction?.message?.accountKeys;
  const pre = transaction.meta?.preBalances;
  const post = transaction.meta?.postBalances;
  if (!Array.isArray(keys) || !Array.isArray(pre) || !Array.isArray(post)) return null;
  const index = keys.findIndex((key) => (typeof key === "string" ? key : key?.pubkey) === walletAddress);
  if (index < 0 || index >= pre.length || index >= post.length) return null;

  const before = safeInteger(pre[index]);
  const after = safeInteger(post[index]);
  const fee = index === 0 ? safeInteger(transaction.meta?.fee) : 0n;
  if (before === null || after === null || fee === null) return null;

  const lamportDelta = after - before + fee;
  const native = decimalDiv(lamportDelta.toString(), "1000000000", 9);
  return decimalAdd(native, signedQuantity(balanceDeltas.deltas.get(SOL_MINT)));
}

export function exactQuoteAmount(
  transaction: BalanceTransaction,
  balanceDeltas: WalletBalanceDeltas,
  walletAddress: string,
  quote: string,
  kind: string,
): string | null {
  let signedQuoteDelta: string | null = null;
  const normalizedQuote = quote.toUpperCase();

  if (normalizedQuote === "USD" || normalizedQuote === "USDC" || normalizedQuote === "USDT") {
    signedQuoteDelta = decimalAdd(
      signedQuantity(balanceDeltas.deltas.get(USDC_MINT)),
      signedQuantity(balanceDeltas.deltas.get(USDT_MINT)),
    );
  } else if (normalizedQuote === "SOL") {
    signedQuoteDelta = nativeSolDelta(transaction, walletAddress, balanceDeltas);
  } else {
    return null;
  }

  if (signedQuoteDelta === null) return null;
  const amount = kind === "buy" ? decimalSub("0", signedQuoteDelta) : signedQuoteDelta;
  return decimalCompare(amount, "0") > 0 ? amount : null;
}
