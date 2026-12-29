import { env } from "@/env";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { getHistoricalTokenUsd } from "@/providers/birdeye";

export async function resolveExpiredAlphaCalls(limit = 20) {
  if (!env.BIRDEYE_API_KEY) {
    return { resolved: 0, skipped: 0, reason: "BIRDEYE_API_KEY is not configured." };
  }

  const db = getAdminSupabase();
  const now = new Date();
  const { data: calls, error } = await db
    .from("alpha_calls")
    .select("id,mint,direction,entry_price_usd,expires_at")
    .eq("status", "open")
    .lte("expires_at", now.toISOString())
    .order("expires_at", { ascending: true })
    .limit(limit);

  if (error) throw new Error(error.message);
  let resolved = 0;
  let skipped = 0;

  for (const call of calls ?? []) {
    const expiry = new Date(call.expires_at).getTime() / 1000;
    const mark = await getHistoricalTokenUsd(call.mint, expiry);
    const entry = Number(call.entry_price_usd);
    if (!mark || !Number.isFinite(entry) || entry <= 0) {
      skipped += 1;
      continue;
    }

    const rawReturnPct = ((mark - entry) / entry) * 100;
    const directionalReturn = call.direction === "short" ? -rawReturnPct : rawReturnPct;
    const outcome = Math.abs(directionalReturn) < 0.000001
      ? "breakeven"
      : directionalReturn > 0 ? "win" : "loss";

    const { error: resultError } = await db.from("alpha_call_results").upsert({
      call_id: call.id,
      resolution_price_usd: mark,
      return_pct: directionalReturn,
      outcome,
      data_source: "Birdeye historical_price_unix (minute-bucket mark)",
      resolved_at: new Date().toISOString(),
    }, { onConflict: "call_id" });
    if (resultError) throw new Error(resultError.message);

    const { error: updateError } = await db
      .from("alpha_calls")
      .update({ status: "resolved" })
      .eq("id", call.id)
      .eq("status", "open");
    if (updateError) throw new Error(updateError.message);
    resolved += 1;
  }

  return { resolved, skipped };
}
