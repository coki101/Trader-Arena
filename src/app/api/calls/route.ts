import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, queryOne } from "@/lib/db/neon";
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

const callSelect = `
  select c.id,c.mint,c.direction,c.entry_price_usd,c.target_price_usd,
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
`;

export async function GET() {
  try {
    const calls = await query(callSelect + " order by c.created_at desc limit 50");
    return NextResponse.json({ calls });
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
    const call = await queryOne(
      `insert into public.alpha_calls(
         author_id,mint,direction,entry_price_usd,target_price_usd,timeframe,expires_at
       )
       values ($1,$2,$3,$4,$5,$6,$7)
       returning id,mint,direction,entry_price_usd,target_price_usd,timeframe,created_at,expires_at,status`,
      [
        user.id, parsed.data.mint, parsed.data.direction, parsed.data.entryPriceUsd,
        parsed.data.targetPriceUsd ?? null, parsed.data.timeframe, parsed.data.expiresAt,
      ],
    );
    return NextResponse.json({ call }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not publish call.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
