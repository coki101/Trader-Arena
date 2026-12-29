import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/auth/request-user";

const battleSchema = z.object({
  title: z.string().trim().min(3).max(80),
  period: z.enum(["weekly", "monthly", "custom"]),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
});

export async function GET() {
  try {
    const { data, error } = await getAdminSupabase()
      .from("trader_battles")
      .select("id,title,period,starts_at,ends_at,status,scoring_method,created_at,creator:profiles(handle),participants:battle_participants(id,wallet:tracked_wallets(address,display_label)),results:battle_results(wallet_id,return_pct,max_drawdown_pct,score,rank,resolved_at)")
      .order("starts_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return NextResponse.json({ battles: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Battles unavailable.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Connect and verify a wallet to create a battle." }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = battleSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid battle fields." }, { status: 400 });

  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (endsAt <= startsAt || startsAt.getTime() < Date.now() - 60_000) {
    return NextResponse.json({ error: "Battle dates must be valid and in the future." }, { status: 400 });
  }

  try {
    const { data, error } = await getAdminSupabase().from("trader_battles").insert({
      created_by: user.id,
      title: parsed.data.title,
      period: parsed.data.period,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      status: "scheduled",
      scoring_method: "risk_adjusted_return",
    }).select("id,title,period,starts_at,ends_at,status,scoring_method,created_at").single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ battle: data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create battle.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
