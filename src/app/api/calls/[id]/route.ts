import { NextRequest, NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/admin";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const { data, error } = await getAdminSupabase()
      .from("alpha_calls")
      .select("id,mint,direction,entry_price_usd,target_price_usd,timeframe,created_at,expires_at,status,author:profiles(handle,display_name),result:alpha_call_results(resolution_price_usd,return_pct,outcome,data_source,resolved_at)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    return NextResponse.json({ call: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Call unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
