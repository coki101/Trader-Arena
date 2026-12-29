import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const { data, error } = await getAdminSupabase()
      .from("trader_metrics")
      .select("wallet_id,realized_pnl_usd,closed_trades,win_rate,max_drawdown_pct,coverage_ratio,reputation_score,confidence_score,history_complete,updated_at,tracked_wallet:tracked_wallets(address,display_label)")
      .order("updated_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return NextResponse.json({ traders: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Trader directory unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
