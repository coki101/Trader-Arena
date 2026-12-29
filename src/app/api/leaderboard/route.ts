import { NextResponse } from "next/server";
import { query } from "@/lib/db/neon";

export async function GET() {
  try {
    const traders = await query(
      `select tm.wallet_id, tm.realized_pnl_usd, tm.closed_trades, tm.win_rate,
              tm.max_drawdown_pct, tm.coverage_ratio, tm.reputation_score,
              tm.confidence_score, tm.score_version, tm.updated_at,
              jsonb_build_object('address',tw.address,'display_label',tw.display_label) as tracked_wallet
       from public.trader_metrics tm
       join public.tracked_wallets tw on tw.id = tm.wallet_id
       where tw.is_public = true
         and tm.history_complete = true
         and tm.reputation_score is not null
         and tm.coverage_ratio >= 0.9
         and tm.unparsed_transactions_count = 0
         and tm.unsupported_swaps_count = 0
       order by tm.reputation_score desc
       limit 50`,
    );
    return NextResponse.json({ traders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Leaderboard unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
