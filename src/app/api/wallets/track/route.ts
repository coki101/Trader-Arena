import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/auth/request-user";
import { isSolanaAddress } from "@/modules/wallets/address";

const requestSchema = z.object({
  address: z.string().trim().min(32).max(44),
  label: z.string().trim().max(48).optional(),
});

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Connect and verify a wallet before tracking." }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success || !isSolanaAddress(parsed.data.address)) {
    return NextResponse.json({ error: "Enter a valid Solana wallet address." }, { status: 400 });
  }

  try {
    const db = getAdminSupabase();
    const address = parsed.data.address;
    const { error: createError } = await db.from("tracked_wallets").upsert({
      address,
      created_by: user.id,
      display_label: parsed.data.label || null,
      is_public: true,
    }, { onConflict: "address", ignoreDuplicates: true });
    if (createError) throw new Error(createError.message);

    const { data: wallet, error: walletError } = await db
      .from("tracked_wallets").select("id,address,sync_status,history_complete").eq("address", address).single();
    if (walletError || !wallet) throw new Error(walletError?.message ?? "Could not load tracked wallet.");

    const { error: watchlistError } = await db.from("watchlists").upsert({
      user_id: user.id,
      wallet_id: wallet.id,
    }, { onConflict: "user_id,wallet_id", ignoreDuplicates: true });
    if (watchlistError) throw new Error(watchlistError.message);

    if (wallet.sync_status !== "synced") {
      const { data: activeJobs, error: activeJobError } = await db
        .from("ingestion_jobs")
        .select("id")
        .eq("wallet_id", wallet.id)
        .eq("job_type", "wallet_sync")
        .in("status", ["queued", "processing"])
        .limit(1);
      if (activeJobError) throw new Error(activeJobError.message);
      if (!activeJobs?.length) {
        const { error: jobError } = await db.from("ingestion_jobs").insert({
          wallet_id: wallet.id,
          job_type: wallet.history_complete ? "wallet_refresh" : "wallet_sync",
          status: "queued",
          attempts: 0,
          progress: {},
        });
        if (jobError && jobError.code !== "23505") throw new Error(jobError.message);
      }
    }

    return NextResponse.json({
      ok: true,
      wallet: { id: wallet.id, address: wallet.address, syncStatus: wallet.sync_status },
      message: "Wallet added to your watchlist. Historical sync is queued.",
    }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not track wallet.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
