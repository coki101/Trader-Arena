import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/auth/request-user";
import { isSolanaAddress } from "@/modules/wallets/address";

const callSchema = z.object({
  mint: z.string().trim(),
  direction: z.enum(["long", "short"]),
  entryPriceUsd: z.number().positive(),
  targetPriceUsd: z.number().positive().optional(),
  timeframe: z.enum(["1h", "4h", "24h", "7d", "30d"]),
  expiresAt: z.string().datetime(),
});

export async function GET() {
  try {
    const { data, error } = await getAdminSupabase()
      .from("alpha_calls")
      .select("id,mint,direction,entry_price_usd,target_price_usd,timeframe,created_at,expires_at,status,author:profiles(handle,display_name),result:alpha_call_results(resolution_price_usd,return_pct,outcome,data_source,resolved_at)")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return NextResponse.json({ calls: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Calls unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Connect and verify a wallet to publish a call." }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = callSchema.safeParse(body);
  if (!parsed.success || !isSolanaAddress(parsed.data.mint)) {
    return NextResponse.json({ error: "Invalid call fields or token mint." }, { status: 400 });
  }
  if (new Date(parsed.data.expiresAt).getTime() <= Date.now()) {
    return NextResponse.json({ error: "Expiration must be in the future." }, { status: 400 });
  }

  try {
    const { data, error } = await getAdminSupabase().from("alpha_calls").insert({
      author_id: user.id,
      mint: parsed.data.mint,
      direction: parsed.data.direction,
      entry_price_usd: parsed.data.entryPriceUsd,
      target_price_usd: parsed.data.targetPriceUsd ?? null,
      timeframe: parsed.data.timeframe,
      expires_at: parsed.data.expiresAt,
    }).select("id,mint,direction,entry_price_usd,target_price_usd,timeframe,created_at,expires_at,status").single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ call: data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not publish call.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
