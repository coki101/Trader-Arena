import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, queryOne } from "@/lib/db/neon";
import { getRequestUser } from "@/lib/auth/request-user";

const battleSchema = z.object({
  title: z.string().trim().min(3).max(80),
  period: z.enum(["weekly", "monthly", "custom"]),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
});

export async function GET() {
  try {
    const battles = await query(
      `select b.id,b.title,b.period,b.starts_at,b.ends_at,b.status,
              b.scoring_method,b.created_at,
              jsonb_build_object('handle',creator.handle) as creator,
              coalesce((
                select jsonb_agg(jsonb_build_object(
                  'id',bp.id,
                  'wallet',jsonb_build_object('address',tw.address,'display_label',tw.display_label)
                ) order by bp.joined_at)
                from public.battle_participants bp
                join public.tracked_wallets tw on tw.id = bp.wallet_id
                where bp.battle_id = b.id
              ), '[]'::jsonb) as participants,
              coalesce((
                select jsonb_agg(jsonb_build_object(
                  'wallet_id',br.wallet_id,'return_pct',br.return_pct,
                  'max_drawdown_pct',br.max_drawdown_pct,'score',br.score,
                  'rank',br.rank,'resolved_at',br.resolved_at
                ) order by br.rank nulls last)
                from public.battle_results br where br.battle_id = b.id
              ), '[]'::jsonb) as results
       from public.trader_battles b
       join public.profiles creator on creator.id = b.created_by
       order by b.starts_at desc
       limit 50`,
    );
    return NextResponse.json({ battles });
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
    const battle = await queryOne(
      `insert into public.trader_battles(
         created_by,title,period,starts_at,ends_at,status,scoring_method
       )
       values ($1,$2,$3,$4,$5,'scheduled','risk_adjusted_return')
       returning id,title,period,starts_at,ends_at,status,scoring_method,created_at`,
      [user.id, parsed.data.title, parsed.data.period, startsAt.toISOString(), endsAt.toISOString()],
    );
    return NextResponse.json({ battle }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create battle.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
