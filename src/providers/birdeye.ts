import { env } from "@/env";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const cache = new Map<number, { value: number | null; expiresAt: number }>();

export async function getHistoricalSolUsd(timestampSeconds: number): Promise<number | null> {
  if (!env.BIRDEYE_API_KEY || !Number.isFinite(timestampSeconds) || timestampSeconds <= 0) {
    return null;
  }

  const timestamp = Math.floor(timestampSeconds);
  const cached = cache.get(timestamp);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const url = new URL("https://public-api.birdeye.so/defi/historical_price_unix");
  url.searchParams.set("address", SOL_MINT);
  url.searchParams.set("unixtime", String(timestamp));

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
  cache.set(timestamp, { value: parsed, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
  return parsed;
}
