import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, queryOne, withTransaction } from "@/lib/db/neon";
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
    const wallet = await withTransaction(async (client) => {
      const result = await client.query(
        `insert into public.tracked_wallets(address, created_by, display_label, is_public)
         values ($1,$2,$3,true)
         on conflict (address) do update set updated_at = tracked_wallets.updated_at
         returning id,address,sync_status,history_complete`,
        [parsed.data.address, user.id, parsed.data.label || null],
      );
      const tracked = result.rows[0] as {
        id: string; address: string; sync_status: string; history_complete: boolean;
      };

      await client.query(
        `insert into public.watchlists(user_id, wallet_id)
         values ($1,$2) on conflict (user_id,wallet_id) do nothing`,
        [user.id, tracked.id],
      );
      if (tracked.sync_status !== "synced") {
        await client.query(
          `insert into public.ingestion_jobs(wallet_id, job_type, status, attempts, progress)
           values ($1,$2,'queued',0,'{}'::jsonb)
           on conflict do nothing`,
          [tracked.id, tracked.history_complete ? "wallet_refresh" : "wallet_sync"],
        );
      }
      return tracked;
    });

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
