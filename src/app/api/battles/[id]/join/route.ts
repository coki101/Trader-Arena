import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/lib/db/neon";
import { getRequestUser } from "@/lib/auth/request-user";
import { isSolanaAddress } from "@/modules/wallets/address";

const schema = z.object({ address: z.string().trim().min(32).max(44) });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id: battleId } = await context.params;

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success || !isSolanaAddress(parsed.data.address)) {
    return NextResponse.json({ error: "A valid Solana address is required." }, { status: 400 });
  }

  try {
    const participant = await withTransaction(async (client) => {
      const connected = await client.query(
        `select id from public.connected_wallets
         where user_id = $1 and wallet_address = $2
         limit 1`,
        [user.id, parsed.data.address],
      );
      if (!connected.rows[0]) {
        throw Object.assign(new Error("You can only enter with a wallet verified by your account."), { status: 403 });
      }

      const battleResult = await client.query(
        `select id,status,starts_at,ends_at
         from public.trader_battles
         where id = $1
         for update`,
        [battleId],
      );
      const battle = battleResult.rows[0] as {
        id: string; status: string; starts_at: string; ends_at: string;
      } | undefined;
      if (!battle || !["scheduled", "active"].includes(battle.status)) {
        throw Object.assign(new Error("Battle is not accepting entries."), { status: 409 });
      }
      if (new Date(battle.ends_at).getTime() <= Date.now()) {
        throw Object.assign(new Error("Battle entry has closed."), { status: 409 });
      }

      const walletResult = await client.query(
        `insert into public.tracked_wallets(address,created_by,is_public)
         values ($1,$2,true)
         on conflict (address) do update set updated_at = tracked_wallets.updated_at
         returning id,sync_status,history_complete`,
        [parsed.data.address, user.id],
      );
      const wallet = walletResult.rows[0] as {
        id: string; sync_status: string; history_complete: boolean;
      };

      await client.query(
        `insert into public.watchlists(user_id,wallet_id)
         values ($1,$2) on conflict (user_id,wallet_id) do nothing`,
        [user.id, wallet.id],
      );

      if (wallet.sync_status !== "synced") {
        await client.query(
          `insert into public.ingestion_jobs(wallet_id,job_type,status,attempts,progress)
           values ($1,$2,'queued',0,'{}'::jsonb)
           on conflict do nothing`,
          [wallet.id, wallet.history_complete ? "wallet_refresh" : "wallet_sync"],
        );
      }

      const inserted = await client.query(
        `insert into public.battle_participants(battle_id,wallet_id)
         values ($1,$2)
         on conflict (battle_id,wallet_id) do nothing
         returning id,battle_id,wallet_id,joined_at`,
        [battleId, wallet.id],
      );
      if (inserted.rows[0]) return inserted.rows[0];
      const existing = await client.query(
        `select id,battle_id,wallet_id,joined_at
         from public.battle_participants
         where battle_id = $1 and wallet_id = $2`,
        [battleId, wallet.id],
      );
      return existing.rows[0];
    });
    return NextResponse.json({ participant, joined: true }, { status: 201 });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    const message = error instanceof Error ? error.message : "Could not join battle.";
    return NextResponse.json({ error: message }, { status });
  }
}
