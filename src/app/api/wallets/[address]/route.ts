import { NextRequest, NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/admin";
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
    const db = getAdminSupabase();
    const { data: wallet, error: walletError } = await db
      .from("tracked_wallets")
      .select("id,address,display_label,sync_status,last_synced_at,history_complete,indexed_transactions,last_error,created_at")
      .eq("address", address)
      .eq("is_public", true)
      .maybeSingle();
    if (walletError) throw new Error(walletError.message);
    if (!wallet) return NextResponse.json({ error: "Wallet has not been indexed." }, { status: 404 });

    const [metrics, positions, swaps, snapshots, reconciliation, realizedMatches] = await Promise.all([
      db.from("trader_metrics").select("*").eq("wallet_id", wallet.id).maybeSingle(),
      db.from("trading_positions").select("mint,quantity,known_cost_basis_usd,unknown_basis_quantity,realized_pnl_usd,current_price_usd,current_price_source,current_price_observed_at,unrealized_pnl_usd").eq("wallet_id", wallet.id).order("known_cost_basis_usd", { ascending: false }).limit(100),
      db.from("swaps").select("signature,leg_index,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_sol,fee_usd,block_time,pnl_eligible").eq("wallet_id", wallet.id).order("block_time", { ascending: false }).limit(100),
      db.from("portfolio_snapshots").select("captured_at,total_value_usd,realized_pnl_usd,unrealized_pnl_usd,known_cost_basis_usd,unknown_basis_quantity,unpriced_position_count,valuation_status,source_version").eq("wallet_id", wallet.id).order("captured_at", { ascending: false }).limit(90),
      db.from("accounting_reconciliation").select("status,warnings,created_at,accounting_version,event_count,unparsed_transaction_count").eq("wallet_id", wallet.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("realized_trade_matches").select("mint,buy_signature,buy_leg_index,sell_signature,sell_leg_index,quantity,entry_unit_cost_usd,cost_basis_usd,gross_proceeds_usd,exit_fee_usd,net_proceeds_usd,realized_pnl_usd,acquired_at,closed_at,holding_seconds,sale_fully_matched,sale_basis_fully_known,accounting_version").eq("wallet_id", wallet.id).order("closed_at", { ascending: false }).limit(100),
    ]);
    if (metrics.error || positions.error || swaps.error || snapshots.error || reconciliation.error || realizedMatches.error) {
      throw new Error(metrics.error?.message ?? positions.error?.message ?? swaps.error?.message ?? snapshots.error?.message ?? reconciliation.error?.message ?? realizedMatches.error?.message);
    }

    const mints = [...new Set([
      ...(positions.data ?? []).map((position) => position.mint),
      ...(realizedMatches.data ?? []).map((match) => match.mint),
    ])];
    const metadata = mints.length
      ? await db.from("token_metadata").select("mint,symbol,name,logo_uri").in("mint", mints)
      : { data: [], error: null };
    if (metadata.error) throw new Error(metadata.error.message);

    const portfolio = snapshots.data?.[0] ?? null;
    const staleAfterMs = 15 * 60 * 1000;
    const now = Date.now();
    const valuedPositions = (positions.data ?? []).map((position) => ({
      ...position,
      price_is_stale: position.current_price_observed_at
        ? now - new Date(position.current_price_observed_at).getTime() > staleAfterMs
        : false,
    }));
    const portfolioWithFreshness = portfolio ? {
      ...portfolio,
      is_stale: now - new Date(portfolio.captured_at).getTime() > staleAfterMs,
    } : null;

    return NextResponse.json({
      wallet,
      metrics: metrics.data,
      positions: valuedPositions,
      activity: swaps.data ?? [],
      realizedMatches: realizedMatches.data ?? [],
      portfolio: portfolioWithFreshness,
      performanceHistory: (snapshots.data ?? []).reverse(),
      tokenMetadata: metadata.data ?? [],
      reconciliation: reconciliation.data ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wallet profile unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
