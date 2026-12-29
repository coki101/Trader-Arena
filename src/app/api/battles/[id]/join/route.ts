import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSupabase } from "@/lib/supabase/admin";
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
    const db = getAdminSupabase();
    const { data: connected, error: connectedError } = await db
      .from("connected_wallets")
      .select("id")
      .eq("user_id", user.id)
      .eq("wallet_address", parsed.data.address)
      .maybeSingle();
    if (connectedError) throw new Error(connectedError.message);
    if (!connected) return NextResponse.json({ error: "You can only enter with a wallet verified by your account." }, { status: 403 });

    const { data: battle, error: battleError } = await db
      .from("trader_battles")
      .select("id,status,starts_at,ends_at")
      .eq("id", battleId)
      .maybeSingle();
    if (battleError) throw new Error(battleError.message);
    if (!battle || !["scheduled", "active"].includes(battle.status)) {
      return NextResponse.json({ error: "Battle is not accepting entries." }, { status: 409 });
    }
    if (new Date(battle.ends_at).getTime() <= Date.now()) {
      return NextResponse.json({ error: "Battle entry has closed." }, { status: 409 });
    }

    const { error: walletUpsertError } = await db.from("tracked_wallets").upsert({
      address: parsed.data.address,
      created_by: user.id,
      is_public: true,
    }, { onConflict: "address", ignoreDuplicates: true });
    if (walletUpsertError) throw new Error(walletUpsertError.message);
    const { data: wallet, error: walletError } = await db
      .from("tracked_wallets").select("id").eq("address", parsed.data.address).single();
    if (walletError || !wallet) throw new Error(walletError?.message ?? "Could not resolve wallet.");

    const { error: joinError } = await db.from("battle_participants").upsert({
      battle_id: battleId,
      wallet_id: wallet.id,
    }, { onConflict: "battle_id,wallet_id", ignoreDuplicates: true });
    if (joinError) throw new Error(joinError.message);
    const { data: participant, error: participantError } = await db
      .from("battle_participants")
      .select("id,battle_id,wallet_id,joined_at")
      .eq("battle_id", battleId)
      .eq("wallet_id", wallet.id)
      .single();
    if (participantError) throw new Error(participantError.message);
    return NextResponse.json({ participant, joined: true }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not join battle.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
