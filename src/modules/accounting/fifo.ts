export type TradeKind = "buy" | "sell";

export type AccountingTrade = {
  signature: string;
  kind: TradeKind;
  mint: string;
  tokenAmount: number;
  valueUsd: number | null;
  feeUsd: number | null;
  time: number;
};

export type OpenLot = {
  mint: string;
  signature: string;
  acquiredAt: number;
  remainingQty: number;
  unitCostUsd: number | null;
};

export type PositionResult = {
  mint: string;
  quantity: number;
  knownCostBasisUsd: number;
  unknownBasisQuantity: number;
  realizedPnlUsd: number;
  matchedQuantity: number;
};

export type FifoResult = {
  positions: PositionResult[];
  openLots: OpenLot[];
  realizedPnlUsd: number;
  realizedCostBasisUsd: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  profitFactor: number | null;
  closedTrades: number;
  wins: number;
  winRate: number | null;
  maxDrawdownPct: number | null;
  eligibleTrades: number;
  fullyPricedTrades: number;
  coverageRatio: number;
  unmatchedSaleQuantity: number;
  unknownBasisSoldQuantity: number;
};

type MutableLot = OpenLot;
type MutablePosition = PositionResult;

const EPSILON = 1e-10;
const finitePositive = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value > 0;

export function calculateFifo(input: AccountingTrade[]): FifoResult {
  const trades = [...input].sort(
    (a, b) => a.time - b.time || a.signature.localeCompare(b.signature),
  );
  const lots = new Map<string, MutableLot[]>();
  const positions = new Map<string, MutablePosition>();
  let realizedPnlUsd = 0;
  let realizedCostBasisUsd = 0;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let closedTrades = 0;
  let wins = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdownPct = 0;
  let unmatchedSaleQuantity = 0;
  let unknownBasisSoldQuantity = 0;
  let fullyPricedTrades = 0;

  const positionFor = (mint: string): MutablePosition => {
    let position = positions.get(mint);
    if (!position) {
      position = {
        mint,
        quantity: 0,
        knownCostBasisUsd: 0,
        unknownBasisQuantity: 0,
        realizedPnlUsd: 0,
        matchedQuantity: 0,
      };
      positions.set(mint, position);
    }
    return position;
  };

  for (const trade of trades) {
    if (
      !trade.signature ||
      !trade.mint ||
      !Number.isFinite(trade.tokenAmount) ||
      trade.tokenAmount <= 0 ||
      !Number.isFinite(trade.time)
    ) continue;

    const position = positionFor(trade.mint);
    const tokenLots = lots.get(trade.mint) ?? [];
    lots.set(trade.mint, tokenLots);

    const feeKnown = trade.feeUsd !== null && Number.isFinite(trade.feeUsd) && trade.feeUsd >= 0;
    const valueKnown = finitePositive(trade.valueUsd);

    if (trade.kind === "buy") {
      const knownBasis = valueKnown && feeKnown;
      const totalCost = knownBasis ? trade.valueUsd! + trade.feeUsd! : null;
      tokenLots.push({
        mint: trade.mint,
        signature: trade.signature,
        acquiredAt: trade.time,
        remainingQty: trade.tokenAmount,
        unitCostUsd: knownBasis ? totalCost! / trade.tokenAmount : null,
      });
      if (!knownBasis) position.unknownBasisQuantity += trade.tokenAmount;
      continue;
    }

    const netProceeds = valueKnown && feeKnown ? trade.valueUsd! - trade.feeUsd! : null;
    const totalSaleQuantity = trade.tokenAmount;
    let remainingToSell = trade.tokenAmount;
    let matchedQuantity = 0;
    let matchedKnownBasis = 0;
    let salePnl = 0;
    let saleHasUnknownBasis = false;
    let saleValueUnknown = netProceeds === null;

    while (remainingToSell > EPSILON && tokenLots.length > 0) {
      const lot = tokenLots[0]!;
      const consumed = Math.min(lot.remainingQty, remainingToSell);
      if (consumed <= EPSILON) {
        tokenLots.shift();
        continue;
      }

      matchedQuantity += consumed;
      remainingToSell -= consumed;

      if (lot.unitCostUsd === null) {
        saleHasUnknownBasis = true;
        unknownBasisSoldQuantity += consumed;
      } else {
        const cost = consumed * lot.unitCostUsd;
        matchedKnownBasis += cost;
        position.knownCostBasisUsd = Math.max(0, position.knownCostBasisUsd - cost);
        if (netProceeds !== null) {
          const proceedsShare = netProceeds * (consumed / totalSaleQuantity);
          const pnl = proceedsShare - cost;
          salePnl += pnl;
        }
      }

      lot.remainingQty -= consumed;
      if (lot.unitCostUsd === null) {
        position.unknownBasisQuantity = Math.max(0, position.unknownBasisQuantity - consumed);
      }
      if (lot.remainingQty <= EPSILON) tokenLots.shift();
    }

    position.matchedQuantity += matchedQuantity;
    unmatchedSaleQuantity += Math.max(0, remainingToSell);

    if (netProceeds !== null && matchedKnownBasis > 0) {
      const knownProceeds = netProceeds * (matchedKnownBasis /
        Math.max(matchedKnownBasis, matchedKnownBasis + (saleHasUnknownBasis ? 0 : 0)));
      // Allocate proceeds only to the known-basis portion; unknown-cost lots do not become zero-cost wins.
      const knownQty = matchedQuantity - (saleHasUnknownBasis ? 0 : 0);
      const allocatedProceeds = knownQty > 0
        ? netProceeds * (knownQty / totalSaleQuantity)
        : knownProceeds;
      const recognizedPnl = saleHasUnknownBasis
        ? allocatedProceeds - matchedKnownBasis
        : salePnl;
      if (!saleValueUnknown) {
        realizedPnlUsd += recognizedPnl;
        realizedCostBasisUsd += matchedKnownBasis;
        position.realizedPnlUsd += recognizedPnl;
        if (recognizedPnl > 0) grossProfitUsd += recognizedPnl;
        if (recognizedPnl < 0) grossLossUsd += Math.abs(recognizedPnl);
      }
    }

    const fullyMatched = remainingToSell <= EPSILON;
    if (fullyMatched && matchedQuantity > 0 && !saleHasUnknownBasis && !saleValueUnknown && matchedKnownBasis > 0) {
      closedTrades += 1;
      if (salePnl > 0) wins += 1;
      equity += salePnl;
      peak = Math.max(peak, equity);
      if (peak > 0) {
        maxDrawdownPct = Math.max(maxDrawdownPct, (peak - equity) / peak);
      }
    }
  }

  for (const [mint, tokenLots] of lots) {
    const position = positionFor(mint);
    for (const lot of tokenLots) {
      if (lot.remainingQty <= EPSILON) continue;
      position.quantity += lot.remainingQty;
      if (lot.unitCostUsd === null) {
        position.unknownBasisQuantity += 0;
      } else {
        position.knownCostBasisUsd += lot.remainingQty * lot.unitCostUsd;
      }
    }
  }

  const eligibleTrades = trades.filter((trade) =>
    trade.signature && trade.mint && Number.isFinite(trade.tokenAmount) && trade.tokenAmount > 0,
  ).length;
  fullyPricedTrades = trades.filter((trade) =>
    finitePositive(trade.valueUsd) && trade.feeUsd !== null &&
    Number.isFinite(trade.feeUsd) && trade.feeUsd >= 0,
  ).length;

  return {
    positions: [...positions.values()],
    openLots: [...lots.values()].flat().filter((lot) => lot.remainingQty > EPSILON),
    realizedPnlUsd,
    realizedCostBasisUsd,
    grossProfitUsd,
    grossLossUsd,
    profitFactor: grossLossUsd > 0 ? grossProfitUsd / grossLossUsd : grossProfitUsd > 0 ? null : 0,
    closedTrades,
    wins,
    winRate: closedTrades > 0 ? wins / closedTrades : null,
    maxDrawdownPct: closedTrades > 0 ? maxDrawdownPct : null,
    eligibleTrades,
    fullyPricedTrades,
    coverageRatio: eligibleTrades > 0 ? fullyPricedTrades / eligibleTrades : 0,
    unmatchedSaleQuantity,
    unknownBasisSoldQuantity,
  };
}
