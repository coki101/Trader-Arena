export type DexScreenerPair = {
  chainId?: string;
  priceUsd?: string | null;
  baseToken?: { address?: string; name?: string; symbol?: string };
  liquidity?: { usd?: number | null };
  volume?: { h24?: number | null };
};

export type MarketPrice = {
  mint: string;
  priceUsd: number;
  source: "dexscreener";
  observedAt: string;
  liquidityUsd: number;
  symbol: string | null;
  name: string | null;
};

export function selectBestSolanaPrice(
  mint: string,
  pairs: DexScreenerPair[],
  observedAt = new Date().toISOString(),
): MarketPrice | null {
  const candidates = pairs
    .filter((pair) => pair.chainId === "solana" && pair.baseToken?.address === mint)
    .map((pair) => ({
      pair,
      price: Number(pair.priceUsd),
      liquidity: Number(pair.liquidity?.usd ?? 0),
    }))
    .filter((item) =>
      Number.isFinite(item.price) && item.price > 0 &&
      Number.isFinite(item.liquidity) && item.liquidity > 0,
    )
    .sort((a, b) => b.liquidity - a.liquidity || Number(b.pair.volume?.h24 ?? 0) - Number(a.pair.volume?.h24 ?? 0));

  const best = candidates[0];
  if (!best) return null;
  return {
    mint,
    priceUsd: best.price,
    source: "dexscreener",
    observedAt,
    liquidityUsd: best.liquidity,
    symbol: best.pair.baseToken?.symbol ?? null,
    name: best.pair.baseToken?.name ?? null,
  };
}

export async function fetchSolanaTokenPrices(
  mints: string[],
): Promise<{ prices: Map<string, MarketPrice>; warnings: string[] }> {
  const prices = new Map<string, MarketPrice>();
  const warnings: string[] = [];
  const unique = [...new Set(mints.filter(Boolean))];

  // Official DEX Screener token endpoint accepts up to 30 addresses per request.
  for (let offset = 0; offset < unique.length; offset += 30) {
    const batch = unique.slice(offset, offset + 30);
    try {
      const response = await fetch(
        `https://api.dexscreener.com/tokens/v1/solana/${batch.join(",")}`,
        { cache: "no-store", signal: AbortSignal.timeout(10_000) },
      );
      if (!response.ok) {
        warnings.push(`DEX Screener HTTP ${response.status} for batch ${Math.floor(offset / 30) + 1}.`);
        continue;
      }
      const payload = await response.json() as DexScreenerPair[];
      if (!Array.isArray(payload)) {
        warnings.push("DEX Screener returned an unexpected price payload.");
        continue;
      }
      const observedAt = new Date().toISOString();
      for (const mint of batch) {
        const price = selectBestSolanaPrice(mint, payload, observedAt);
        if (price) prices.set(mint, price);
      }
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : "DEX Screener request failed.");
    }
  }
  return { prices, warnings };
}
