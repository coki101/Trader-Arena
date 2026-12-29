import { withTransaction } from "@/lib/db/neon";
import { fetchSolanaTokenPrices } from "@/providers/dexscreener";
import {
  decimalAdd, decimalCompare, decimalMax, decimalMul, decimalSub,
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

type PositionPriceUpdate = {
  mint: string;
  price_usd: string;
  source: string;
  observed_at: string;
  unrealized_pnl_usd: string;
};

type TokenMetadataUpdate = {
  mint: string;
  symbol: string | null;
  name: string | null;
  source: string;
  updated_at: string;
};

type TokenPriceInsert = {
  mint: string;
  observed_at: string;
  price_usd: string;
  source: string;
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

  const positionUpdates: PositionPriceUpdate[] = [];
  const metadataUpdates: TokenMetadataUpdate[] = [];
  const priceInserts: TokenPriceInsert[] = [];

  for (const position of open) {
    knownCostBasisUsd = decimalAdd(knownCostBasisUsd, position.knownCostBasisUsd);
    unknownBasisQuantity = decimalAdd(unknownBasisQuantity, position.unknownBasisQuantity);
    if (decimalCompare(position.unknownBasisQuantity, "0") > 0) {
      warnings.push(`Unknown acquisition cost: ${position.mint}`);
    }

    const price = prices.get(position.mint);

    if (!price) {
      unpricedPositionCount += 1;
      warnings.push(`Missing market price: ${position.mint}`);
      // A provider timeout or missing pool is not evidence that the previous
      // stored price was invalid. Preserve it and let the API mark it stale.
      continue;
    }

    const marketValue = decimalMul(position.quantity, price.priceUsd);
    const knownQuantity = decimalMax("0", decimalSub(position.quantity, position.unknownBasisQuantity));
    const unrealized = decimalSub(
      decimalMul(knownQuantity, price.priceUsd),
      position.knownCostBasisUsd,
    );
    totalValueUsd = decimalAdd(totalValueUsd, marketValue);
    unrealizedPnlUsd = decimalAdd(unrealizedPnlUsd, unrealized);

    positionUpdates.push({
      mint: position.mint,
      price_usd: price.priceUsd,
      source: price.source,
      observed_at: price.observedAt,
      unrealized_pnl_usd: unrealized,
    });
    metadataUpdates.push({
      mint: price.mint,
      symbol: price.symbol,
      name: price.name,
      source: price.source,
      updated_at: observedAt,
    });
    priceInserts.push({
      mint: price.mint,
      observed_at: price.observedAt,
      price_usd: price.priceUsd,
      source: price.source,
    });

  }

  const valuationStatus = open.length === 0
    ? "unavailable"
    : unpricedPositionCount === 0 ? "complete" : prices.size === 0 ? "unavailable" : "partial";
  const snapshotDay = observedAt.slice(0, 10);
  // A partial sum is not a portfolio total. Expose totals only when every open
  // position has a fresh price; incomplete attempts preserve only a prior
  // complete snapshot.
  const snapshotTotalValue = valuationStatus === "complete" ? totalValueUsd : null;
  const snapshotUnrealizedPnl = valuationStatus === "complete" ? unrealizedPnlUsd : null;

  // Persist current marks, metadata, observations and the snapshot atomically.
  // Three batched writes replace the previous per-position network round-trips.
  await withTransaction(async (client) => {
    if (positionUpdates.length > 0) {
      await client.query(
        `update public.trading_positions p
         set current_price_usd = x.price_usd,
             current_price_source = x.source,
             current_price_observed_at = x.observed_at,
             unrealized_pnl_usd = x.unrealized_pnl_usd,
             updated_at = now()
         from jsonb_to_recordset($2::jsonb) as x(
           mint text, price_usd numeric, source text,
           observed_at timestamptz, unrealized_pnl_usd numeric
         )
         where p.wallet_id = $1 and p.mint = x.mint`,
        [walletId, JSON.stringify(positionUpdates)],
      );

      await client.query(
        `insert into public.token_metadata as existing(mint, symbol, name, source, updated_at)
         select x.mint, x.symbol, x.name, x.source, x.updated_at
         from jsonb_to_recordset($1::jsonb) as x(
           mint text, symbol text, name text, source text, updated_at timestamptz
         )
         on conflict (mint) do update set
           symbol = coalesce(excluded.symbol, existing.symbol),
           name = coalesce(excluded.name, existing.name),
           source = excluded.source,
           updated_at = excluded.updated_at`,
        [JSON.stringify(metadataUpdates)],
      );

      await client.query(
        `insert into public.token_prices(mint, observed_at, price_usd, source, granularity_seconds)
         select x.mint, x.observed_at, x.price_usd, x.source, 0
         from jsonb_to_recordset($1::jsonb) as x(
           mint text, observed_at timestamptz, price_usd numeric, source text
         )
         on conflict (mint, observed_at, source) do update
           set price_usd = excluded.price_usd`,
        [JSON.stringify(priceInserts)],
      );
    }

    await client.query(
      `insert into public.portfolio_snapshots as existing(
         wallet_id, captured_at, snapshot_day, total_value_usd, realized_pnl_usd,
         unrealized_pnl_usd, known_cost_basis_usd, unknown_basis_quantity,
         unpriced_position_count, valuation_status, source_version, metadata
       )
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
       on conflict (wallet_id, snapshot_day) do update set
         captured_at = case
           when excluded.valuation_status = 'complete' then excluded.captured_at
           when existing.valuation_status = 'complete' then existing.captured_at
           else excluded.captured_at end,
         total_value_usd = case
           when excluded.valuation_status = 'complete' then excluded.total_value_usd
           when existing.valuation_status = 'complete' then existing.total_value_usd
           else null end,
         unrealized_pnl_usd = case
           when excluded.valuation_status = 'complete' then excluded.unrealized_pnl_usd
           when existing.valuation_status = 'complete' then existing.unrealized_pnl_usd
           else null end,
         realized_pnl_usd = excluded.realized_pnl_usd,
         known_cost_basis_usd = excluded.known_cost_basis_usd,
         unknown_basis_quantity = excluded.unknown_basis_quantity,
         unpriced_position_count = excluded.unpriced_position_count,
         valuation_status = excluded.valuation_status,
         source_version = excluded.source_version,
         metadata = excluded.metadata`,
      [
        walletId, observedAt, snapshotDay,
        snapshotTotalValue,
        realizedPnlUsd,
        snapshotUnrealizedPnl,
        knownCostBasisUsd, unknownBasisQuantity, unpricedPositionCount,
        valuationStatus, "portfolio-valuation-v4-complete-only-totals",
        JSON.stringify({
          requestedAt: observedAt,
          priceProvider: "dexscreener",
          pricedPositions: prices.size,
          totalOpenPositions: open.length,
          warnings,
          quoteTimestampSemantics: "provider-fetch-time",
          totalValueSemantics: "complete-only",
        }),
      ],
    );
  });

  return {
    totalValueUsd: snapshotTotalValue,
    unrealizedPnlUsd: snapshotUnrealizedPnl,
    knownCostBasisUsd,
    unknownBasisQuantity,
    unpricedPositionCount,
    valuationStatus,
    warnings,
  };
}
