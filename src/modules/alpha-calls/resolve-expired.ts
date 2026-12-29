import { env } from "@/env";
import { query } from "@/lib/db/neon";
import { getHistoricalTokenUsd } from "@/providers/birdeye";

export async function resolveExpiredAlphaCalls(limit = 20) {
  if (!env.BIRDEYE_API_KEY) {
    return { resolved: 0, skipped: 0, reason: "BIRDEYE_API_KEY is not configured." };
  }

  const calls = await query<{
    id: string;
    mint: string;
    direction: "long" | "short";
    entry_price_usd: string;
    expires_at: string;
  }>(
    `select id, mint, direction, entry_price_usd::text as entry_price_usd, expires_at
     from public.alpha_calls
     where status = 'open' and expires_at <= now()
     order by expires_at asc
     limit $1`,
    [limit],
  );

  let resolved = 0;
  let skipped = 0;
  for (const call of calls) {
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

    await query(
      `insert into public.alpha_call_results(
         call_id, resolution_price_usd, return_pct, outcome, data_source, resolved_at
       )
       values ($1,$2,$3,$4,$5,now())
       on conflict (call_id) do update set
         resolution_price_usd = excluded.resolution_price_usd,
         return_pct = excluded.return_pct,
         outcome = excluded.outcome,
         data_source = excluded.data_source,
         resolved_at = excluded.resolved_at`,
      [
        call.id, mark, directionalReturn, outcome,
        "Birdeye historical_price_unix (minute-bucket mark)",
      ],
    );
    await query(
      "update public.alpha_calls set status = 'resolved' where id = $1 and status = 'open'",
      [call.id],
    );
    resolved += 1;
  }
  return { resolved, skipped };
}
