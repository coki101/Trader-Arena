import { query } from "@/lib/db/neon";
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
      await query(
        `update public.trading_positions
         set current_price_usd = null, current_price_source = null,
             current_price_observed_at = null, unrealized_pnl_usd = null
         where wallet_id = $1 and mint = $2`,
        [walletId, position.mint],
      );
      continue;
    }

    const marketValue = decimalMul(position.quantity, String(price.priceUsd));
    const knownQuantity = decimalMax("0", decimalSub(position.quantity, position.unknownBasisQuantity));
    const unrealized = decimalSub(
      decimalMul(knownQuantity, String(price.priceUsd)),
      position.knownCostBasisUsd,
    );
    totalValueUsd = decimalAdd(totalValueUsd, marketValue);
    unrealizedPnlUsd = decimalAdd(unrealizedPnlUsd, unrealized);

    await query(
      `update public.trading_positions
       set current_price_usd = $3, current_price_source = $4,
           current_price_observed_at = $5, unrealized_pnl_usd = $6,
           updated_at = now()
       where wallet_id = $1 and mint = $2`,
      [walletId, position.mint, String(price.priceUsd), price.source, price.observedAt, unrealized],
    );

    await query(
      `insert into public.token_metadata(mint, symbol, name, source, updated_at)
       values ($1, $2, $3, $4, $5)
       on conflict (mint) do update set
         symbol = excluded.symbol, name = excluded.name,
         source = excluded.source, updated_at = excluded.updated_at`,
      [price.mint, price.symbol, price.name, price.source, observedAt],
    );

    await query(
      `insert into public.token_prices(mint, observed_at, price_usd, source, granularity_seconds)
       values ($1, $2, $3, $4, 0)
       on conflict (mint, observed_at, source) do update set price_usd = excluded.price_usd`,
      [price.mint, price.observedAt, String(price.priceUsd), price.source],
    );

    if (decimalCompare(position.unknownBasisQuantity, "0") > 0) {
      warnings.push(`Unknown acquisition cost: ${position.mint}`);
    }
  }

  const valuationStatus = open.length === 0
    ? "unavailable"
    : unpricedPositionCount === 0 ? "complete" : prices.size === 0 ? "unavailable" : "partial";
  const snapshotDay = observedAt.slice(0, 10);
  await query(
    `insert into public.portfolio_snapshots(
       wallet_id, captured_at, snapshot_day, total_value_usd, realized_pnl_usd,
       unrealized_pnl_usd, known_cost_basis_usd, unknown_basis_quantity,
       unpriced_position_count, valuation_status, source_version, metadata
     )
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
     on conflict (wallet_id, snapshot_day) do update set
       captured_at = excluded.captured_at,
       total_value_usd = excluded.total_value_usd,
       realized_pnl_usd = excluded.realized_pnl_usd,
       unrealized_pnl_usd = excluded.unrealized_pnl_usd,
       known_cost_basis_usd = excluded.known_cost_basis_usd,
       unknown_basis_quantity = excluded.unknown_basis_quantity,
       unpriced_position_count = excluded.unpriced_position_count,
       valuation_status = excluded.valuation_status,
       source_version = excluded.source_version,
       metadata = excluded.metadata`,
    [
      walletId, observedAt, snapshotDay,
      open.length === 0 || prices.size === 0 ? null : totalValueUsd,
      realizedPnlUsd,
      open.length === 0 || prices.size === 0 ? null : unrealizedPnlUsd,
      knownCostBasisUsd, unknownBasisQuantity, unpricedPositionCount,
      valuationStatus, "portfolio-valuation-v2-decimal",
      JSON.stringify({
        priceProvider: "dexscreener",
        pricedPositions: prices.size,
        totalOpenPositions: open.length,
        warnings,
      }),
    ],
  );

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
