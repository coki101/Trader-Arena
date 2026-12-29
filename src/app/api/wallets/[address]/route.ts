import { NextRequest, NextResponse } from "next/server";
import { query, queryOne } from "@/lib/db/neon";
import { isSolanaAddress } from "@/modules/wallets/address";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ address: string }> },
) {
  const { address } = await context.params;
  if (!isSolanaAddress(address)) {
    return NextResponse.json({ error: "Invalid Solana address." }, { status: 400 });
  }

  try {
    const wallet = await queryOne(
      `select id,address,display_label,sync_status,last_synced_at,history_complete,
              indexed_transactions,last_error,created_at
       from public.tracked_wallets
       where address = $1 and is_public = true`,
      [address],
    );
    if (!wallet) return NextResponse.json({ error: "Wallet has not been indexed." }, { status: 404 });

    const [metrics, positions, swaps, snapshots, reconciliation, realizedMatches] = await Promise.all([
      queryOne("select * from public.trader_metrics where wallet_id = $1", [wallet.id]),
      query(
        `select mint,quantity,known_cost_basis_usd,unknown_basis_quantity,realized_pnl_usd,
                current_price_usd,current_price_source,current_price_observed_at,unrealized_pnl_usd
         from public.trading_positions
         where wallet_id = $1
         order by known_cost_basis_usd desc
         limit 100`,
        [wallet.id],
      ),
      query(
        `select signature,leg_index,kind,mint,token_amount,quote_asset,quote_amount,
                quote_value_usd,fee_sol,fee_usd,block_time,pnl_eligible
         from public.swaps where wallet_id = $1
         order by block_time desc limit 100`,
        [wallet.id],
      ),
      query(
        `select captured_at,total_value_usd,realized_pnl_usd,unrealized_pnl_usd,
                known_cost_basis_usd,unknown_basis_quantity,unpriced_position_count,
                valuation_status,source_version
         from public.portfolio_snapshots where wallet_id = $1
         order by captured_at desc limit 90`,
        [wallet.id],
      ),
      queryOne(
        `select status,warnings,created_at,accounting_version,event_count,unparsed_transaction_count
         from public.accounting_reconciliation where wallet_id = $1
         order by created_at desc limit 1`,
        [wallet.id],
      ),
      query(
        `select mint,buy_signature,buy_leg_index,sell_signature,sell_leg_index,quantity,
                entry_unit_cost_usd,cost_basis_usd,gross_proceeds_usd,exit_fee_usd,
                net_proceeds_usd,realized_pnl_usd,acquired_at,closed_at,holding_seconds,
                sale_fully_matched,sale_basis_fully_known,accounting_version
         from public.realized_trade_matches where wallet_id = $1
         order by closed_at desc limit 100`,
        [wallet.id],
      ),
    ]);

    const mints = [...new Set([
      ...positions.map((position) => position.mint),
      ...realizedMatches.map((match) => match.mint),
    ])];
    const tokenMetadata = mints.length
      ? await query(
          "select mint,symbol,name,logo_uri from public.token_metadata where mint = any($1::text[])",
          [mints],
        )
      : [];

    const staleAfterMs = 15 * 60 * 1000;
    const now = Date.now();
    const valuedPositions = positions.map((position) => ({
      ...position,
      price_is_stale: position.current_price_observed_at
        ? now - new Date(position.current_price_observed_at).getTime() > staleAfterMs
        : false,
    }));
    const portfolio = snapshots[0] ?? null;
    const portfolioWithFreshness = portfolio ? {
      ...portfolio,
      is_stale: now - new Date(portfolio.captured_at).getTime() > staleAfterMs,
    } : null;

    return NextResponse.json({
      wallet,
      metrics,
      positions: valuedPositions,
      activity: swaps,
      realizedMatches,
      portfolio: portfolioWithFreshness,
      performanceHistory: snapshots.reverse(),
      tokenMetadata,
      reconciliation,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wallet profile unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
