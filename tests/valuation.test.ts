import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PoolClient } from "@neondatabase/serverless";
import { withTransaction } from "@/lib/db/neon";
import { fetchSolanaTokenPrices } from "@/providers/dexscreener";
import { valueWalletPortfolio } from "@/modules/accounting/valuation";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("@/lib/db/neon", () => ({
  withTransaction: vi.fn(),
}));

vi.mock("@/providers/dexscreener", () => ({
  fetchSolanaTokenPrices: vi.fn(),
}));

describe("portfolio valuation persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.query.mockResolvedValue({ rows: [] });
    vi.mocked(withTransaction).mockImplementation(async (operation) =>
      operation({ query: mocks.query } as unknown as PoolClient),
    );
  });

  it("preserves the last valid position mark when DEX Screener returns no price", async () => {
    vi.mocked(fetchSolanaTokenPrices).mockResolvedValue({
      prices: new Map(),
      warnings: ["DEX Screener request timed out."],
    });

    const result = await valueWalletPortfolio(
      "wallet-1",
      [{
        mint: "Mint111111111111111111111111111111111111111",
        quantity: "10",
        knownCostBasisUsd: "5",
        unknownBasisQuantity: "0",
        realizedPnlUsd: "0",
        matchedQuantity: "0",
      }],
      "0",
    );

    expect(result.valuationStatus).toBe("unavailable");
    expect(result.unpricedPositionCount).toBe(1);
    expect(result.totalValueUsd).toBeNull();
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(mocks.query).toHaveBeenCalledOnce();
    const snapshotSql = String(mocks.query.mock.calls[0]?.[0]);
    expect(snapshotSql).toContain("insert into public.portfolio_snapshots as existing");
    expect(snapshotSql).toContain("existing.total_value_usd");
    expect(snapshotSql).toContain("existing.captured_at");
    expect(mocks.query.mock.calls.some(([sql]) => String(sql).includes("update public.trading_positions"))).toBe(false);
  });

  it("does not publish a partial sum as the total portfolio value", async () => {
    vi.mocked(fetchSolanaTokenPrices).mockResolvedValue({
      prices: new Map([[
        "Mint111111111111111111111111111111111111111",
        {
          mint: "Mint111111111111111111111111111111111111111",
          priceUsd: "2",
          source: "dexscreener",
          observedAt: "2026-12-29T20:00:00.000Z",
          liquidityUsd: 10000,
          symbol: "TEST",
          name: "Test Token",
        },
      ]]),
      warnings: [],
    });

    const result = await valueWalletPortfolio(
      "wallet-1",
      [
        {
          mint: "Mint111111111111111111111111111111111111111",
          quantity: "10",
          knownCostBasisUsd: "5",
          unknownBasisQuantity: "0",
          realizedPnlUsd: "0",
          matchedQuantity: "0",
        },
        {
          mint: "Mint222222222222222222222222222222222222222",
          quantity: "20",
          knownCostBasisUsd: "10",
          unknownBasisQuantity: "0",
          realizedPnlUsd: "0",
          matchedQuantity: "0",
        },
      ],
      "0",
    );

    expect(result.valuationStatus).toBe("partial");
    expect(result.unpricedPositionCount).toBe(1);
    expect(result.totalValueUsd).toBeNull();
    expect(result.unrealizedPnlUsd).toBeNull();

    const snapshotCall = mocks.query.mock.calls.at(-1);
    const snapshotSql = String(snapshotCall?.[0]);
    const snapshotValues = snapshotCall?.[1] as unknown[];
    expect(snapshotSql).toContain("when excluded.valuation_status = 'complete' then excluded.total_value_usd");
    expect(snapshotSql).toContain("when existing.valuation_status = 'complete' then existing.total_value_usd");
    expect(snapshotValues[3]).toBeNull();
    expect(snapshotValues[5]).toBeNull();
  });

  it("batches position, metadata and price writes into one database transaction", async () => {
    vi.mocked(fetchSolanaTokenPrices).mockResolvedValue({
      prices: new Map([[
        "Mint111111111111111111111111111111111111111",
        {
          mint: "Mint111111111111111111111111111111111111111",
          priceUsd: "2.123456789012345678",
          source: "dexscreener",
          observedAt: "2026-12-29T20:00:00.000Z",
          liquidityUsd: 10000,
          symbol: "TEST",
          name: "Test Token",
        },
      ]]),
      warnings: [],
    });

    const result = await valueWalletPortfolio(
      "wallet-1",
      [{
        mint: "Mint111111111111111111111111111111111111111",
        quantity: "10",
        knownCostBasisUsd: "5",
        unknownBasisQuantity: "0",
        realizedPnlUsd: "0",
        matchedQuantity: "0",
      }],
      "0",
    );

    expect(result.valuationStatus).toBe("complete");
    expect(result.totalValueUsd).toBe("21.23456789012345678");
    expect(result.unrealizedPnlUsd).toBe("16.23456789012345678");
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(mocks.query).toHaveBeenCalledTimes(4);
  });
});
