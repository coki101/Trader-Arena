import { describe, expect, it } from "vitest";
import type { FifoResult } from "../src/modules/accounting/fifo";
import { scoreTrader } from "../src/modules/reputation/score";

const result = (closedTrades: number, coverageRatio: number): FifoResult => ({
  positions: [],
  openLots: [],
  realizedMatches: [],
  realizedPnlUsd: "100",
  realizedCostBasisUsd: "100",
  grossProfitUsd: "150",
  grossLossUsd: "50",
  profitFactor: 3,
  closedTrades,
  wins: 12,
  winRate: 0.6,
  maxDrawdownPct: 0.2,
  eligibleTrades: 40,
  fullyPricedTrades: Math.round(40 * coverageRatio),
  coverageRatio,
  unmatchedSaleQuantity: "0",
  unknownBasisSoldQuantity: "0",
  unmatchedTransferOutQuantity: "0",
});

describe("trader reputation sample and coverage gates", () => {
  it("does not score wallets below the minimum closed-trade sample", () => {
    const score = scoreTrader(result(19, 1));
    expect(score.eligible).toBe(false);
    expect(score.score).toBeNull();
    expect(score.reason).toContain("at least 20");
  });

  it("does not score wallets below 90 percent data coverage", () => {
    const score = scoreTrader(result(25, 0.89));
    expect(score.eligible).toBe(false);
    expect(score.score).toBeNull();
    expect(score.reason).toContain("coverage");
  });

  it("withholds ranking when portfolio-equity drawdown is unavailable", () => {
    const sample = { ...result(25, 0.9), maxDrawdownPct: null };
    const score = scoreTrader(sample);
    expect(score.eligible).toBe(false);
    expect(score.score).toBeNull();
    expect(score.riskScore).toBeNull();
    expect(score.reason).toContain("Portfolio-equity drawdown is unavailable");
  });

  it("scores sufficiently sampled and covered data", () => {
    const score = scoreTrader(result(25, 0.9));
    expect(score.eligible).toBe(true);
    expect(score.score).not.toBeNull();
    expect(score.modelVersion).toBe("2026-12-29-v3");
  });
});
