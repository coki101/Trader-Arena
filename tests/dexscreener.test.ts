import { describe, expect, it } from "vitest";
import { selectBestSolanaPrice, type DexScreenerPair } from "../src/providers/dexscreener";

describe("DEX Screener price selection", () => {
  const mint = "Mint111111111111111111111111111111111111111";

  it("selects the highest-liquidity Solana pool for the requested base token", () => {
    const pairs: DexScreenerPair[] = [
      { chainId: "ethereum", baseToken: { address: mint }, priceUsd: "2", liquidity: { usd: 100000 } },
      { chainId: "solana", baseToken: { address: mint }, priceUsd: "1.25", liquidity: { usd: 1000 } },
      { chainId: "solana", baseToken: { address: mint }, priceUsd: "1.20", liquidity: { usd: 9000 } },
    ];
    expect(selectBestSolanaPrice(mint, pairs, "2026-12-29T00:00:00.000Z")?.priceUsd).toBe("1.20");
  });

  it("preserves the provider's full decimal precision", () => {
    const exactPrice = "0.000000000000000000123456789123456789";
    const pairs: DexScreenerPair[] = [
      { chainId: "solana", baseToken: { address: mint }, priceUsd: exactPrice, liquidity: { usd: 9000 } },
    ];
    expect(selectBestSolanaPrice(mint, pairs)?.priceUsd).toBe(exactPrice);
  });

  it("does not accept quote-side prices as if they were the requested token price", () => {
    const pairs: DexScreenerPair[] = [
      { chainId: "solana", baseToken: { address: "OtherMint" }, priceUsd: "5", liquidity: { usd: 5000 } },
    ];
    expect(selectBestSolanaPrice(mint, pairs)).toBeNull();
  });

  it("does not fabricate a price for missing or zero-liquidity pools", () => {
    const pairs: DexScreenerPair[] = [
      { chainId: "solana", baseToken: { address: mint }, priceUsd: null, liquidity: { usd: 5000 } },
      { chainId: "solana", baseToken: { address: mint }, priceUsd: "1", liquidity: { usd: 0 } },
    ];
    expect(selectBestSolanaPrice(mint, pairs)).toBeNull();
  });
});
