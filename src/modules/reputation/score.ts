import { decimalToNumber } from "@/lib/decimal";
import type { FifoResult } from "@/modules/accounting/fifo";

export const REPUTATION_MODEL_VERSION = "2026-12-29-v3";
export const MIN_CLOSED_TRADES = 20;
export const MIN_DATA_COVERAGE = 0.9;

const clamp = (value: number, min = 0, max = 100) => Math.min(max, Math.max(min, value));

export type ReputationResult = {
  modelVersion: string;
  eligible: boolean;
  score: number | null;
  confidence: number;
  performanceScore: number | null;
  riskScore: number | null;
  consistencyScore: number | null;
  reason: string | null;
};

export function scoreTrader(result: FifoResult): ReputationResult {
  const confidence = clamp(
    Math.min(result.closedTrades / 50, 1) * 100 * result.coverageRatio,
  );
  if (result.closedTrades < MIN_CLOSED_TRADES) {
    return {
      modelVersion: REPUTATION_MODEL_VERSION,
      eligible: false,
      score: null,
      confidence,
      performanceScore: null,
      riskScore: null,
      consistencyScore: null,
      reason: `Requires at least ${MIN_CLOSED_TRADES} fully matched, priced closed trades.`,
    };
  }
  if (result.coverageRatio < MIN_DATA_COVERAGE) {
    return {
      modelVersion: REPUTATION_MODEL_VERSION,
      eligible: false,
      score: null,
      confidence,
      performanceScore: null,
      riskScore: null,
      consistencyScore: null,
      reason: `Data coverage is below ${Math.round(MIN_DATA_COVERAGE * 100)}%.`,
    };
  }

  if (result.maxDrawdownPct === null || !Number.isFinite(result.maxDrawdownPct) ||
      result.maxDrawdownPct < 0 || result.maxDrawdownPct > 1) {
    return {
      modelVersion: REPUTATION_MODEL_VERSION,
      eligible: false,
      score: null,
      confidence,
      performanceScore: null,
      riskScore: null,
      consistencyScore: null,
      reason: "Portfolio-equity drawdown is unavailable; a complete equity and capital-flow history is required for risk scoring.",
    };
  }

  const realizedPnl = decimalToNumber(result.realizedPnlUsd);
  const realizedCostBasis = decimalToNumber(result.realizedCostBasisUsd);
  const roi = realizedCostBasis > 0 ? realizedPnl / realizedCostBasis : 0;
  const performanceScore = clamp(50 + roi * 25);
  const profitFactor = result.profitFactor === null ? 3 : result.profitFactor;
  const consistencyScore = clamp((result.winRate ?? 0) * 100);
  const riskScore = clamp(100 - result.maxDrawdownPct * 100);
  const profitFactorScore = clamp((Math.min(profitFactor, 3) / 3) * 100);
  const score = Math.round(
    performanceScore * 0.35 +
    profitFactorScore * 0.25 +
    consistencyScore * 0.2 +
    riskScore * 0.2,
  );

  return {
    modelVersion: REPUTATION_MODEL_VERSION,
    eligible: true,
    score,
    confidence,
    performanceScore: Math.round(performanceScore),
    riskScore: Math.round(riskScore),
    consistencyScore: Math.round(consistencyScore),
    reason: null,
  };
}
