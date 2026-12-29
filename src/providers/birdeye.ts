import { env } from "@/env";

const cache = new Map<string, { value: number | null; expiresAt: number }>();
const inFlight = new Map<string, Promise<number | null>>();

/**
 * Historical USD mark sampled at the midpoint of the containing minute.
 * Minute-level caching reduces provider requests while keeping the approximation explicit.
 */
export async function getHistoricalTokenUsd(mint: string, timestampSeconds: number): Promise<number | null> {
  if (!env.BIRDEYE_API_KEY || !mint || !Number.isFinite(timestampSeconds) || timestampSeconds <= 0) {
    return null;
  }

  const minute = Math.floor(timestampSeconds / 60);
  const key = `${mint}:${minute}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const request = (async () => {
  const url = new URL("https://public-api.birdeye.so/defi/historical_price_unix");
  url.searchParams.set("address", mint);
  url.searchParams.set("unixtime", String(minute * 60 + 30));

  const response = await fetch(url, {
    headers: {
      "X-API-KEY": env.BIRDEYE_API_KEY,
      "x-chain": "solana",
      accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Birdeye returned HTTP ${response.status}.`);

  const payload = await response.json() as {
    data?: { value?: number | string; price?: number | string };
  };
  const raw = payload.data?.value ?? payload.data?.price;
  const value = Number(raw);
  const parsed = Number.isFinite(value) && value > 0 ? value : null;
  cache.set(key, { value: parsed, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
  return parsed;
  })();
  inFlight.set(key, request);
  try {
    return await request;
  } finally {
    inFlight.delete(key);
  }
}

export function getHistoricalSolUsd(timestampSeconds: number): Promise<number | null> {
  return getHistoricalTokenUsd("So11111111111111111111111111111111111111112", timestampSeconds);
}
