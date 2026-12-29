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

    const [metrics, positions, swaps] = await Promise.all([
      db.from("trader_metrics").select("*").eq("wallet_id", wallet.id).maybeSingle(),
      db.from("trading_positions").select("*").eq("wallet_id", wallet.id).order("known_cost_basis_usd", { ascending: false }).limit(100),
      db.from("swaps").select("signature,kind,mint,token_amount,quote_asset,quote_amount,quote_value_usd,fee_sol,fee_usd,block_time,pnl_eligible").eq("wallet_id", wallet.id).order("block_time", { ascending: false }).limit(100),
    ]);
    if (metrics.error || positions.error || swaps.error) {
      throw new Error(metrics.error?.message ?? positions.error?.message ?? swaps.error?.message);
    }

    return NextResponse.json({
      wallet,
      metrics: metrics.data,
      positions: positions.data ?? [],
      activity: swaps.data ?? [],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wallet profile unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
