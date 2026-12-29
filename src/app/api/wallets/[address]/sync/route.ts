import { NextRequest, NextResponse } from "next/server";
import { query, queryOne } from "@/lib/db/neon";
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
    const wallet = await queryOne<{
      id: string; address: string; history_complete: boolean; sync_status: string; last_refresh_at: string | null;
    }>(
      `select id,address,history_complete,sync_status,last_refresh_at
       from public.tracked_wallets where address = $1 and is_public = true`,
      [address],
    );
    if (!wallet) return NextResponse.json({ error: "Wallet has not been indexed." }, { status: 404 });

    const active = await queryOne<{ id: string; status: string }>(
      `select id,status from public.ingestion_jobs
       where wallet_id = $1
         and job_type in ('wallet_sync','wallet_refresh')
         and status in ('queued','processing')
       limit 1`,
      [wallet.id],
    );
    if (active) {
      return NextResponse.json({
        ok: true, queued: false, status: active.status,
        message: "A wallet synchronization is already active.",
      }, { status: 202 });
    }

    const jobType = wallet.history_complete ? "wallet_refresh" : "wallet_sync";
    const inserted = await query<{ id: string }>(
      `insert into public.ingestion_jobs(wallet_id,job_type,status,attempts,progress)
       values ($1,$2,'queued',0,$3::jsonb)
       on conflict do nothing returning id`,
      [wallet.id, jobType, JSON.stringify({ requestedBy: user.id, requestedAt: new Date().toISOString() })],
    );
    return NextResponse.json({
      ok: true,
      queued: inserted.length > 0,
      status: wallet.sync_status,
      message: inserted.length ? "Wallet synchronization queued." : "A synchronization job is already queued.",
    }, { status: 202 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not queue wallet synchronization.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
