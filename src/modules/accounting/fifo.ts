import {
  decimal,
  decimalAdd,
  decimalCompare,
  decimalDiv,
  decimalMax,
  decimalMin,
  decimalMul,
  decimalSub,
  decimalToNumber,
  type DecimalInput,
} from "@/lib/decimal";

export type TradeKind = "buy" | "sell" | "transfer_in" | "transfer_out";

export type AccountingTrade = {
  signature: string;
  legIndex?: number;
  kind: TradeKind;
  mint: string;
  tokenAmount: DecimalInput;
  valueUsd: DecimalInput | null;
  feeUsd: DecimalInput | null;
  time: number;
};

export type OpenLot = {
  mint: string;
  signature: string;
  legIndex: number;
  acquiredAt: number;
  remainingQty: string;
  unitCostUsd: string | null;
};

export type PositionResult = {
  mint: string;
  quantity: string;
  knownCostBasisUsd: string;
  unknownBasisQuantity: string;
  realizedPnlUsd: string;
  matchedQuantity: string;
};

export type RealizedTradeMatch = {
  mint: string;
  buySignature: string;
  buyLegIndex: number;
  sellSignature: string;
  sellLegIndex: number;
  matchIndex: number;
  quantity: string;
  entryUnitCostUsd: string;
  costBasisUsd: string;
  grossProceedsUsd: string;
  exitFeeUsd: string;
  netProceedsUsd: string;
  realizedPnlUsd: string;
  acquiredAt: number;
  closedAt: number;
  holdingSeconds: number;
  saleFullyMatched: boolean;
  saleBasisFullyKnown: boolean;
};

export type FifoResult = {
  positions: PositionResult[];
  openLots: OpenLot[];
  realizedMatches: RealizedTradeMatch[];
  realizedPnlUsd: string;
  realizedCostBasisUsd: string;
  grossProfitUsd: string;
  grossLossUsd: string;
  profitFactor: number | null;
  closedTrades: number;
  wins: number;
  winRate: number | null;
  maxDrawdownPct: number | null;
  eligibleTrades: number;
  fullyPricedTrades: number;
  coverageRatio: number;
  unmatchedSaleQuantity: string;
  unknownBasisSoldQuantity: string;
  unmatchedTransferOutQuantity: string;
};

type MutableLot = OpenLot;
type MutablePosition = {
  mint: string;
  unknownBasisQuantity: string;
  realizedPnlUsd: string;
  matchedQuantity: string;
};

const ZERO = "0";
const EPSILON = "0.00000000000000000001";
const positive = (value: DecimalInput) => decimalCompare(value, ZERO) > 0;
const finiteDecimal = (value: DecimalInput | null): value is DecimalInput => {
  if (value === null) return false;
  try {
    const number = decimalToNumber(value);
    return Number.isFinite(number);
  } catch {
    return false;
  }
};

export function calculateFifo(input: AccountingTrade[]): FifoResult {
  const seenEvents = new Set<string>();
  const trades = input.filter((trade) => {
    const key = `${trade.signature}:${trade.legIndex ?? 0}:${trade.mint}:${trade.kind}`;
    if (seenEvents.has(key)) return false;
    seenEvents.add(key);
    return true;
  }).sort((a, b) =>
    a.time - b.time ||
    a.signature.localeCompare(b.signature) ||
    (a.legIndex ?? 0) - (b.legIndex ?? 0),
  );

  const lots = new Map<string, MutableLot[]>();
  // Each mint keeps a read cursor into its append-only FIFO lot array.
  // Advancing the cursor is O(1); Array.shift() would reindex the remaining
  // array every time a lot closed and could make large wallet replays quadratic.
  const lotHeads = new Map<string, number>();
  const positions = new Map<string, MutablePosition>();
  const realizedMatches: RealizedTradeMatch[] = [];
  let realizedPnlUsd = ZERO;
  let realizedCostBasisUsd = ZERO;
  let grossProfitUsd = ZERO;
  let grossLossUsd = ZERO;
  let closedTrades = 0;
  let wins = 0;
  let equity = ZERO;
  let peak = ZERO;
  let maxDrawdownPct = 0;
  let unmatchedSaleQuantity = ZERO;
  let unknownBasisSoldQuantity = ZERO;
  let unmatchedTransferOutQuantity = ZERO;
  let fullyPricedTrades = 0;

  const positionFor = (mint: string): MutablePosition => {
    let position = positions.get(mint);
    if (!position) {
      position = { mint, unknownBasisQuantity: ZERO, realizedPnlUsd: ZERO, matchedQuantity: ZERO };
      positions.set(mint, position);
    }
    return position;
  };

  for (const trade of trades) {
    let quantity: string;
    try {
      quantity = decimal(trade.tokenAmount);
    } catch {
      continue;
    }
    if (!trade.signature || !trade.mint || !positive(quantity) || !Number.isFinite(trade.time)) continue;

    const position = positionFor(trade.mint);
    const tokenLots = lots.get(trade.mint) ?? [];
    lots.set(trade.mint, tokenLots);
    const legIndex = trade.legIndex ?? 0;

    if (trade.kind === "transfer_in") {
      tokenLots.push({
        mint: trade.mint,
        signature: trade.signature,
        legIndex,
        acquiredAt: trade.time,
        remainingQty: quantity,
        unitCostUsd: null,
      });
      position.unknownBasisQuantity = decimalAdd(position.unknownBasisQuantity, quantity);
      continue;
    }

    if (trade.kind === "transfer_out") {
      let remainingTransfer = quantity;
      let lotHead = lotHeads.get(trade.mint) ?? 0;
      while (decimalCompare(remainingTransfer, EPSILON) > 0 && lotHead < tokenLots.length) {
        const lot = tokenLots[lotHead]!;
        if (decimalCompare(lot.remainingQty, EPSILON) <= 0) {
          lotHead += 1;
          continue;
        }
        const consumed = decimalMin(lot.remainingQty, remainingTransfer);
        if (decimalCompare(consumed, EPSILON) <= 0) {
          lotHead += 1;
          continue;
        }
        remainingTransfer = decimalSub(remainingTransfer, consumed);
        lot.remainingQty = decimalSub(lot.remainingQty, consumed);
        if (lot.unitCostUsd === null) {
          position.unknownBasisQuantity = decimalMax(ZERO, decimalSub(position.unknownBasisQuantity, consumed));
        }
        if (decimalCompare(lot.remainingQty, EPSILON) <= 0) lotHead += 1;
      }
      lotHeads.set(trade.mint, lotHead);
      unmatchedTransferOutQuantity = decimalAdd(
        unmatchedTransferOutQuantity,
        decimalMax(ZERO, remainingTransfer),
      );
      continue;
    }

    const feeKnown = finiteDecimal(trade.feeUsd) && decimalCompare(trade.feeUsd, ZERO) >= 0;
    const valueKnown = finiteDecimal(trade.valueUsd) && positive(trade.valueUsd);
    if (trade.kind === "buy") {
      const knownBasis = valueKnown && feeKnown;
      const totalCost = knownBasis ? decimalAdd(trade.valueUsd!, trade.feeUsd!) : null;
      tokenLots.push({
        mint: trade.mint,
        signature: trade.signature,
        legIndex,
        acquiredAt: trade.time,
        remainingQty: quantity,
        unitCostUsd: totalCost === null ? null : decimalDiv(totalCost, quantity),
      });
      if (!knownBasis) position.unknownBasisQuantity = decimalAdd(position.unknownBasisQuantity, quantity);
      else fullyPricedTrades += 1;
      continue;
    }

    const netProceeds = valueKnown && feeKnown
      ? decimalSub(trade.valueUsd!, trade.feeUsd!)
      : null;
    const totalSaleQuantity = quantity;
    let remainingToSell = quantity;
    let matchedQuantity = ZERO;
    let knownMatchedQuantity = ZERO;
    let matchedKnownBasis = ZERO;
    let salePnl = ZERO;
    let saleHasUnknownBasis = false;
    let matchIndex = 0;
    let lotHead = lotHeads.get(trade.mint) ?? 0;

    while (decimalCompare(remainingToSell, EPSILON) > 0 && lotHead < tokenLots.length) {
      const lot = tokenLots[lotHead]!;
      if (decimalCompare(lot.remainingQty, EPSILON) <= 0) {
        lotHead += 1;
        continue;
      }
      const consumed = decimalMin(lot.remainingQty, remainingToSell);
      if (decimalCompare(consumed, EPSILON) <= 0) {
        lotHead += 1;
        continue;
      }

      matchedQuantity = decimalAdd(matchedQuantity, consumed);
      remainingToSell = decimalSub(remainingToSell, consumed);
      const proceedsShare = valueKnown
        ? decimalMul(trade.valueUsd!, decimalDiv(consumed, totalSaleQuantity))
        : null;
      const feeShare = feeKnown
        ? decimalMul(trade.feeUsd!, decimalDiv(consumed, totalSaleQuantity))
        : null;

      if (lot.unitCostUsd === null) {
        saleHasUnknownBasis = true;
        unknownBasisSoldQuantity = decimalAdd(unknownBasisSoldQuantity, consumed);
        position.unknownBasisQuantity = decimalMax(ZERO, decimalSub(position.unknownBasisQuantity, consumed));
      } else {
        const cost = decimalMul(consumed, lot.unitCostUsd);
        knownMatchedQuantity = decimalAdd(knownMatchedQuantity, consumed);
        matchedKnownBasis = decimalAdd(matchedKnownBasis, cost);
        if (netProceeds !== null && proceedsShare !== null && feeShare !== null) {
          const netShare = decimalSub(proceedsShare, feeShare);
          const pnl = decimalSub(netShare, cost);
          salePnl = decimalAdd(salePnl, pnl);
          realizedMatches.push({
            mint: trade.mint,
            buySignature: lot.signature,
            buyLegIndex: lot.legIndex,
            sellSignature: trade.signature,
            sellLegIndex: legIndex,
            matchIndex: matchIndex++,
            quantity: consumed,
            entryUnitCostUsd: lot.unitCostUsd,
            costBasisUsd: cost,
            grossProceedsUsd: proceedsShare,
            exitFeeUsd: feeShare,
            netProceedsUsd: netShare,
            realizedPnlUsd: pnl,
            acquiredAt: lot.acquiredAt,
            closedAt: trade.time,
            holdingSeconds: Math.max(0, Math.floor((trade.time - lot.acquiredAt) / 1000)),
            saleFullyMatched: false,
            saleBasisFullyKnown: false,
          });
        }
      }

      lot.remainingQty = decimalSub(lot.remainingQty, consumed);
      if (decimalCompare(lot.remainingQty, EPSILON) <= 0) lotHead += 1;
    }
    lotHeads.set(trade.mint, lotHead);

    position.matchedQuantity = decimalAdd(position.matchedQuantity, matchedQuantity);
    unmatchedSaleQuantity = decimalAdd(unmatchedSaleQuantity, decimalMax(ZERO, remainingToSell));

    if (netProceeds !== null && decimalCompare(knownMatchedQuantity, ZERO) > 0) {
      realizedPnlUsd = decimalAdd(realizedPnlUsd, salePnl);
      realizedCostBasisUsd = decimalAdd(realizedCostBasisUsd, matchedKnownBasis);
      position.realizedPnlUsd = decimalAdd(position.realizedPnlUsd, salePnl);
      if (decimalCompare(salePnl, ZERO) > 0) grossProfitUsd = decimalAdd(grossProfitUsd, salePnl);
      if (decimalCompare(salePnl, ZERO) < 0) grossLossUsd = decimalAdd(grossLossUsd, decimalSub(ZERO, salePnl));
    }

    const fullyMatched = decimalCompare(remainingToSell, EPSILON) <= 0;
    const fullyKnownAndPriced = fullyMatched && matchedQuantity !== ZERO &&
      !saleHasUnknownBasis && netProceeds !== null && decimalCompare(matchedKnownBasis, ZERO) > 0;
    if (fullyKnownAndPriced) {
      closedTrades += 1;
      fullyPricedTrades += 1;
      if (decimalCompare(salePnl, ZERO) > 0) wins += 1;
      equity = decimalAdd(equity, salePnl);
      if (decimalCompare(equity, peak) > 0) peak = equity;
      if (decimalCompare(peak, ZERO) > 0) {
        const drawdown = decimalToNumber(decimalDiv(decimalSub(peak, equity), peak));
        maxDrawdownPct = Math.max(maxDrawdownPct, drawdown);
      } else if (decimalCompare(equity, ZERO) < 0) {
        maxDrawdownPct = 1;
      }
    }

    if (fullyKnownAndPriced) {
      for (let index = realizedMatches.length - matchIndex; index < realizedMatches.length; index += 1) {
        const match = realizedMatches[index]!;
        realizedMatches[index] = {
          ...match,
          saleFullyMatched: true,
          saleBasisFullyKnown: true,
        };
      }
    }
  }

  const resultPositions: PositionResult[] = [];
  const openLots: OpenLot[] = [];
  for (const [mint, tokenLots] of lots) {
    const position = positionFor(mint);
    let quantity = ZERO;
    let knownCostBasisUsd = ZERO;
    const lotHead = lotHeads.get(mint) ?? 0;
    for (let index = lotHead; index < tokenLots.length; index += 1) {
      const lot = tokenLots[index]!;
      if (decimalCompare(lot.remainingQty, EPSILON) <= 0) continue;
      quantity = decimalAdd(quantity, lot.remainingQty);
      openLots.push(lot);
      if (lot.unitCostUsd !== null) {
        knownCostBasisUsd = decimalAdd(knownCostBasisUsd, decimalMul(lot.remainingQty, lot.unitCostUsd));
      }
    }
    if (quantity !== ZERO || position.matchedQuantity !== ZERO || position.realizedPnlUsd !== ZERO) {
      resultPositions.push({
        mint,
        quantity,
        knownCostBasisUsd,
        unknownBasisQuantity: position.unknownBasisQuantity,
        realizedPnlUsd: position.realizedPnlUsd,
        matchedQuantity: position.matchedQuantity,
      });
    }
  }

  const eligibleTrades = trades.filter((trade) =>
    (trade.kind === "buy" || trade.kind === "sell") &&
    trade.signature && trade.mint &&
    (() => { try { return positive(trade.tokenAmount); } catch { return false; } })(),
  ).length;

  return {
    positions: resultPositions,
    openLots,
    realizedMatches,
    realizedPnlUsd,
    realizedCostBasisUsd,
    grossProfitUsd,
    grossLossUsd,
    profitFactor: decimalCompare(grossLossUsd, ZERO) > 0
      ? decimalToNumber(decimalDiv(grossProfitUsd, grossLossUsd))
      : decimalCompare(grossProfitUsd, ZERO) > 0 ? null : 0,
    closedTrades,
    wins,
    winRate: closedTrades > 0 ? wins / closedTrades : null,
    maxDrawdownPct: closedTrades > 0 ? maxDrawdownPct : null,
    eligibleTrades,
    fullyPricedTrades,
    coverageRatio: eligibleTrades > 0 ? fullyPricedTrades / eligibleTrades : 0,
    unmatchedSaleQuantity,
    unknownBasisSoldQuantity,
    unmatchedTransferOutQuantity,
  };
}
