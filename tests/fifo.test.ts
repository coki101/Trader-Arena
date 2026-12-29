import { describe, expect, it } from "vitest";
import { calculateFifo } from "../src/modules/accounting/fifo";

const buy = (signature: string, quantity: string | number, valueUsd: string | number | null, time: number) => ({
  signature, kind: "buy" as const, mint: "MEME", tokenAmount: quantity, valueUsd, feeUsd: "0", time,
});
const sell = (signature: string, quantity: string | number, valueUsd: string | number | null, time: number) => ({
  signature, kind: "sell" as const, mint: "MEME", tokenAmount: quantity, valueUsd, feeUsd: "0", time,
});
const transferIn = (signature: string, quantity: string | number, time: number) => ({
  signature, kind: "transfer_in" as const, mint: "MEME", tokenAmount: quantity, valueUsd: null, feeUsd: null, time,
});
const transferOut = (signature: string, quantity: string | number, time: number) => ({
  signature, kind: "transfer_out" as const, mint: "MEME", tokenAmount: quantity, valueUsd: null, feeUsd: null, time,
});

describe("FIFO accounting", () => {
  it("realizes profit against the oldest known lot and leaves exact remaining cost basis", () => {
    const result = calculateFifo([
      buy("buy-1", "100", "100", 1),
      buy("buy-2", "100", "300", 2),
      sell("sell-1", "100", "250", 3),
    ]);
    expect(result.realizedPnlUsd).toBe("150");
    expect(result.positions[0]?.quantity).toBe("100");
    expect(result.positions[0]?.knownCostBasisUsd).toBe("300");
    expect(result.realizedMatches).toHaveLength(1);
    expect(result.realizedMatches[0]).toMatchObject({
      buySignature: "buy-1", sellSignature: "sell-1", quantity: "100",
      costBasisUsd: "100", grossProceedsUsd: "250", realizedPnlUsd: "150",
      saleFullyMatched: true, saleBasisFullyKnown: true,
    });
  });

  it("does not mislabel realized-PnL drawdown as portfolio-equity drawdown", () => {
    const result = calculateFifo([
      buy("drawdown-buy-1", "10", "100", 1),
      sell("drawdown-sell-1", "10", "150", 2),
      buy("drawdown-buy-2", "10", "100", 3),
      sell("drawdown-sell-2", "10", "50", 4),
    ]);
    expect(result.realizedPnlUsd).toBe("0");
    expect(result.closedTrades).toBe(2);
    expect(result.maxDrawdownPct).toBeNull();
  });

  it("does not turn a sale without known acquisition basis into a zero-cost win", () => {
    const result = calculateFifo([buy("airdrop", 100, null, 1), sell("sale", 100, 500, 2)]);
    expect(result.realizedPnlUsd).toBe("0");
    expect(result.closedTrades).toBe(0);
    expect(result.unknownBasisSoldQuantity).toBe("100");
    expect(result.realizedMatches).toHaveLength(0);
  });

  it("keeps unmatched proceeds out of realized PnL", () => {
    const result = calculateFifo([buy("buy", 10, 100, 1), sell("sale", 20, 400, 2)]);
    expect(result.realizedPnlUsd).toBe("100");
    expect(result.unmatchedSaleQuantity).toBe("10");
    expect(result.realizedMatches[0]?.grossProceedsUsd).toBe("200");
    expect(result.realizedMatches[0]?.saleFullyMatched).toBe(false);
  });

  it("preserves known and unknown remaining acquisition lots", () => {
    const result = calculateFifo([
      buy("unknown", 20, null, 1), buy("known", 10, 50, 2), sell("partial", 5, 40, 3),
    ]);
    expect(result.positions[0]?.quantity).toBe("25");
    expect(result.positions[0]?.unknownBasisQuantity).toBe("15");
    expect(result.positions[0]?.knownCostBasisUsd).toBe("50");
  });

  it("treats transferred-in tokens as unknown-basis FIFO lots before later buys", () => {
    const result = calculateFifo([
      transferIn("deposit", 100, 1), buy("later-buy", 100, 100, 2), sell("sale", 100, 250, 3),
    ]);
    expect(result.realizedPnlUsd).toBe("0");
    expect(result.closedTrades).toBe(0);
    expect(result.unknownBasisSoldQuantity).toBe("100");
    expect(result.positions[0]?.quantity).toBe("100");
    expect(result.positions[0]?.knownCostBasisUsd).toBe("100");
  });

  it("removes transferred-out inventory without recording a sale or profit", () => {
    const result = calculateFifo([
      buy("buy", 100, 100, 1), transferOut("withdrawal", 100, 2), sell("later-sale", 100, 250, 3),
    ]);
    expect(result.realizedPnlUsd).toBe("0");
    expect(result.closedTrades).toBe(0);
    expect(result.unmatchedSaleQuantity).toBe("100");
    expect(result.unmatchedTransferOutQuantity).toBe("0");
    expect(result.positions[0]?.quantity).toBe("0");
  });

  it("tracks withdrawals that exceed locally known inventory", () => {
    const result = calculateFifo([transferOut("unmatched-withdrawal", 50, 1)]);
    expect(result.unmatchedTransferOutQuantity).toBe("50");
    expect(result.eligibleTrades).toBe(0);
  });

  it("keeps a buy with an unknown fee out of known cost basis", () => {
    const result = calculateFifo([{
      signature: "buy-fee-unknown", kind: "buy", mint: "MEME",
      tokenAmount: "10", valueUsd: "100", feeUsd: null, time: 1,
    }]);
    expect(result.positions[0]?.quantity).toBe("10");
    expect(result.positions[0]?.knownCostBasisUsd).toBe("0");
    expect(result.positions[0]?.unknownBasisQuantity).toBe("10");
  });

  it("supports partial sales and preserves exact remaining lot cost", () => {
    const result = calculateFifo([buy("buy", 10, 100, 1), sell("partial-sale", 5, 80, 2)]);
    expect(result.realizedPnlUsd).toBe("30");
    expect(result.positions[0]?.quantity).toBe("5");
    expect(result.positions[0]?.knownCostBasisUsd).toBe("50");
  });

  it("accounts for buy and sell fees in the matched PnL", () => {
    const result = calculateFifo([
      { ...buy("buy-fee", 10, 100, 1), feeUsd: "10" },
      { ...sell("sell-fee", 10, 150, 2), feeUsd: "5" },
    ]);
    expect(result.realizedPnlUsd).toBe("35");
    expect(result.realizedMatches[0]?.exitFeeUsd).toBe("5");
    expect(result.realizedMatches[0]?.costBasisUsd).toBe("110");
  });

  it("records realized losses as negative PnL", () => {
    const result = calculateFifo([buy("loss-buy", 10, 100, 1), sell("loss-sale", 10, 50, 2)]);
    expect(result.realizedPnlUsd).toBe("-50");
    expect(result.grossLossUsd).toBe("50");
    expect(result.wins).toBe(0);
  });

  it("does not double-count duplicate normalized rows", () => {
    const event = buy("duplicate-signature", 10, 100, 1);
    const result = calculateFifo([event, event]);
    expect(result.positions[0]?.quantity).toBe("10");
    expect(result.eligibleTrades).toBe(1);
  });

  it("allows multiple normalized legs from the same signature", () => {
    const result = calculateFifo([
      { ...buy("same-signature", 2, 20, 1), legIndex: 0 },
      { ...buy("same-signature", 3, 30, 1), legIndex: 1 },
    ]);
    expect(result.positions[0]?.quantity).toBe("5");
    expect(result.openLots).toHaveLength(2);
  });

  it("preserves sub-lamport token precision through FIFO matching", () => {
    const result = calculateFifo([
      buy("precise-buy", "1", "1", 1),
      sell("precise-sell", "0.000000000000000001", "0.000000000000000003", 2),
    ]);
    expect(result.positions[0]?.quantity).toBe("0.999999999999999999");
    expect(result.realizedPnlUsd).toBe("0.000000000000000002");
  });

  it("sorts transactions by timestamp rather than provider order", () => {
    const result = calculateFifo([sell("sell", 10, 30, 2), buy("buy", 10, 10, 1)]);
    expect(result.realizedPnlUsd).toBe("20");
    expect(result.closedTrades).toBe(1);
  });

  it("rebuilds thousands of FIFO lots without changing their close order", () => {
    const lotCount = 1200;
    const buys = Array.from({ length: lotCount }, (_, index) =>
      buy(`bulk-buy-${index}`, "1", "1", index + 1),
    );
    const sells = Array.from({ length: lotCount }, (_, index) =>
      sell(`bulk-sell-${index}`, "1", "1", lotCount + index + 1),
    );

    const result = calculateFifo([...buys, ...sells]);
    expect(result.realizedPnlUsd).toBe("0");
    expect(result.positions[0]?.quantity).toBe("0");
    expect(result.closedTrades).toBe(lotCount);
    expect(result.realizedMatches).toHaveLength(lotCount);
    expect(result.realizedMatches[0]?.buySignature).toBe("bulk-buy-0");
    expect(result.realizedMatches.at(-1)?.buySignature).toBe("bulk-buy-1199");
  });
});
