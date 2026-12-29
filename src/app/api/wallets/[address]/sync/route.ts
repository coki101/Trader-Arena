import { NextRequest, NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/auth/request-user";
import { isSolanaAddress } from "@/modules/wallets/address";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ address: string }> },
) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Connect and verify a wallet before requesting synchronization." }, { status: 401 });

  const { address } = await context.params;
  if (!isSolanaAddress(address)) {
    return NextResponse.json({ error: "Invalid Solana address." }, { status: 400 });
  }

  try {
    const db = getAdminSupabase();
    const { data: wallet, error: walletError } = await db
      .from("tracked_wallets")
      .select("id,address,history_complete,sync_status,last_refresh_at")
      .eq("address", address)
      .eq("is_public", true)
      .maybeSingle();
    if (walletError) throw new Error(walletError.message);
    if (!wallet) return NextResponse.json({ error: "Wallet has not been indexed." }, { status: 404 });

    const { data: active, error: activeError } = await db
      .from("ingestion_jobs")
      .select("id,status")
      .eq("wallet_id", wallet.id)
      .in("job_type", ["wallet_sync", "wallet_refresh"])
      .in("status", ["queued", "processing"])
      .limit(1);
    if (activeError) throw new Error(activeError.message);
    if (active?.length) {
      return NextResponse.json({ ok: true, queued: false, status: active[0].status, message: "A wallet synchronization is already active." }, { status: 202 });
    }

    const jobType = wallet.history_complete ? "wallet_refresh" : "wallet_sync";
    const { error: insertError } = await db.from("ingestion_jobs").insert({
      wallet_id: wallet.id,
      job_type: jobType,
      status: "queued",
      attempts: 0,
      progress: { requestedBy: user.id, requestedAt: new Date().toISOString() },
    });
    if (insertError && insertError.code !== "23505") throw new Error(insertError.message);

    return NextResponse.json({
      ok: true,
      queued: !insertError,
      status: wallet.sync_status,
      message: insertError ? "A synchronization job is already queued." : "Wallet synchronization queued.",
    }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not queue wallet synchronization.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
