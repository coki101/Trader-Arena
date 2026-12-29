import { NextRequest, NextResponse } from "next/server";
import { queryOne } from "@/lib/db/neon";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const call = await queryOne(
      `select c.id,c.mint,c.direction,c.entry_price_usd,c.target_price_usd,
              c.timeframe,c.created_at,c.expires_at,c.status,
              jsonb_build_object('handle',p.handle,'display_name',p.display_name) as author,
              case when cr.id is null then null else jsonb_build_object(
                'resolution_price_usd',cr.resolution_price_usd,
                'return_pct',cr.return_pct,'outcome',cr.outcome,
                'data_source',cr.data_source,'resolved_at',cr.resolved_at
              ) end as result
       from public.alpha_calls c
       join public.profiles p on p.id = c.author_id
       left join public.alpha_call_results cr on cr.call_id = c.id
       where c.id = $1`,
      [id],
    );
    if (!call) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    return NextResponse.json({ call });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Call unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
