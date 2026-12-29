import { getAdminSupabase } from "@/lib/supabase/admin";
import { fetchSolanaTokenPrices } from "@/providers/dexscreener";
import {
  decimalAdd, decimalCompare, decimalDiv, decimalMax, decimalMul, decimalSub,
} from "@/lib/decimal";
import type { PositionResult } from "@/modules/accounting/fifo";

export type PortfolioValuation = {
  totalValueUsd: string | null;
  unrealizedPnlUsd: string | null;
  knownCostBasisUsd: string;
  unknownBasisQuantity: string;
  unpricedPositionCount: number;
  valuationStatus: "complete" | "partial" | "unavailable";
  warnings: string[];
};

export async function valueWalletPortfolio(
  walletId: string,
  positions: PositionResult[],
  realizedPnlUsd: string,
): Promise<PortfolioValuation> {
  const db = getAdminSupabase();
  const open = positions.filter((position) => decimalCompare(position.quantity, "0.00000000000000000001") > 0);
  const { prices, warnings } = await fetchSolanaTokenPrices(open.map((position) => position.mint));
  const observedAt = new Date().toISOString();
  let totalValueUsd = "0";
  let unrealizedPnlUsd = "0";
  let knownCostBasisUsd = "0";
  let unknownBasisQuantity = "0";
  let unpricedPositionCount = 0;

  for (const position of open) {
    knownCostBasisUsd = decimalAdd(knownCostBasisUsd, position.knownCostBasisUsd);
    unknownBasisQuantity = decimalAdd(unknownBasisQuantity, position.unknownBasisQuantity);
    const price = prices.get(position.mint);
    if (!price) {
      unpricedPositionCount += 1;
      warnings.push(`Missing market price: ${position.mint}`);
      const { error } = await db.from("trading_positions").update({
        current_price_usd: null,
        current_price_source: null,
        current_price_observed_at: null,
        unrealized_pnl_usd: null,
      }).eq("wallet_id", walletId).eq("mint", position.mint);
      if (error) throw new Error(`Could not clear stale position valuation: ${error.message}`);
      continue;
    }

    const marketValue = decimalMul(position.quantity, String(price.priceUsd));
    const knownQuantity = decimalMax("0", decimalSub(position.quantity, position.unknownBasisQuantity));
    const unrealized = decimalSub(decimalMul(knownQuantity, String(price.priceUsd)), position.knownCostBasisUsd);
    totalValueUsd = decimalAdd(totalValueUsd, marketValue);
    unrealizedPnlUsd = decimalAdd(unrealizedPnlUsd, unrealized);

    const { error: positionError } = await db.from("trading_positions").update({
      current_price_usd: String(price.priceUsd),
      current_price_source: price.source,
      current_price_observed_at: price.observedAt,
      unrealized_pnl_usd: unrealized,
    }).eq("wallet_id", walletId).eq("mint", position.mint);
    if (positionError) throw new Error(`Could not persist position valuation: ${positionError.message}`);

    const { error: metadataError } = await db.from("token_metadata").upsert({
      mint: price.mint,
      symbol: price.symbol,
      name: price.name,
      source: price.source,
      updated_at: observedAt,
    }, { onConflict: "mint" });
    if (metadataError) throw new Error(`Could not persist token metadata: ${metadataError.message}`);

    const { error: priceError } = await db.from("token_prices").upsert({
      mint: price.mint,
      observed_at: price.observedAt,
      price_usd: String(price.priceUsd),
      source: price.source,
      granularity_seconds: 0,
    }, { onConflict: "mint,observed_at,source" });
    if (priceError) throw new Error(`Could not persist token price: ${priceError.message}`);

    if (decimalCompare(position.unknownBasisQuantity, "0") > 0) {
      warnings.push(`Unknown acquisition cost: ${position.mint}`);
    }
  }

  const valuationStatus = open.length === 0
    ? "unavailable"
    : unpricedPositionCount === 0 ? "complete" : prices.size === 0 ? "unavailable" : "partial";
  const snapshotDay = observedAt.slice(0, 10);
  const snapshot = {
    wallet_id: walletId,
    captured_at: observedAt,
    snapshot_day: snapshotDay,
    total_value_usd: open.length === 0 || prices.size === 0 ? null : totalValueUsd,
    realized_pnl_usd: realizedPnlUsd,
    unrealized_pnl_usd: open.length === 0 || prices.size === 0 ? null : unrealizedPnlUsd,
    known_cost_basis_usd: knownCostBasisUsd,
    unknown_basis_quantity: unknownBasisQuantity,
    unpriced_position_count: unpricedPositionCount,
    valuation_status: valuationStatus,
    source_version: "portfolio-valuation-v2-decimal",
    metadata: {
      priceProvider: "dexscreener",
      pricedPositions: prices.size,
      totalOpenPositions: open.length,
      warnings,
    },
  };
  const { error: snapshotError } = await db.from("portfolio_snapshots").upsert(snapshot, {
    onConflict: "wallet_id,snapshot_day",
  });
  if (snapshotError) throw new Error(`Could not persist portfolio snapshot: ${snapshotError.message}`);

  return {
    totalValueUsd: open.length === 0 || prices.size === 0 ? null : totalValueUsd,
    unrealizedPnlUsd: open.length === 0 || prices.size === 0 ? null : unrealizedPnlUsd,
    knownCostBasisUsd,
    unknownBasisQuantity,
    unpricedPositionCount,
    valuationStatus,
    warnings,
  };
}
