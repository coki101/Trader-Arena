import { describe, expect, it } from "vitest";
import { calculateFifo } from "../src/modules/accounting/fifo";

const buy = (signature: string, quantity: number, valueUsd: number | null, time: number) => ({
  signature, kind: "buy" as const, mint: "MEME", tokenAmount: quantity, valueUsd, feeUsd: 0, time,
});
const sell = (signature: string, quantity: number, valueUsd: number | null, time: number) => ({
  signature, kind: "sell" as const, mint: "MEME", tokenAmount: quantity, valueUsd, feeUsd: 0, time,
});

describe("FIFO accounting", () => {
  it("realizes profit against the oldest known lot", () => {
    const result = calculateFifo([
      buy("buy-1", 100, 100, 1),
      buy("buy-2", 100, 300, 2),
      sell("sell-1", 100, 250, 3),
    ]);
    expect(result.realizedPnlUsd).toBe(150);
    expect(result.positions[0]?.quantity).toBe(100);
    expect(result.positions[0]?.knownCostBasisUsd).toBe(300);
  });

  it("does not turn a sale without known acquisition basis into a zero-cost win", () => {
    const result = calculateFifo([
      buy("airdrop", 100, null, 1),
      sell("sale", 100, 500, 2),
    ]);
    expect(result.realizedPnlUsd).toBe(0);
    expect(result.closedTrades).toBe(0);
    expect(result.unknownBasisSoldQuantity).toBe(100);
  });

  it("keeps unmatched proceeds out of realized PnL", () => {
    const result = calculateFifo([
      buy("buy", 10, 100, 1),
      sell("sale", 20, 400, 2),
    ]);
    expect(result.realizedPnlUsd).toBe(100);
    expect(result.unmatchedSaleQuantity).toBe(10);
  });

  it("preserves an unknown remaining acquisition lot", () => {
    const result = calculateFifo([
      buy("unknown", 20, null, 1),
      buy("known", 10, 50, 2),
      sell("partial", 5, 40, 3),
    ]);
    expect(result.positions[0]?.quantity).toBe(25);
    expect(result.positions[0]?.unknownBasisQuantity).toBe(15);
    expect(result.positions[0]?.knownCostBasisUsd).toBe(50);
  });

  it("sorts transactions by timestamp rather than provider order", () => {
    const result = calculateFifo([
      sell("sell", 10, 30, 2),
      buy("buy", 10, 10, 1),
    ]);
    expect(result.realizedPnlUsd).toBe(20);
    expect(result.closedTrades).toBe(1);
  });
});
