import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db/neon";
import { getRequestUser } from "@/lib/auth/request-user";

export async function GET(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const wallets = await query(
      `select wl.created_at,
              jsonb_build_object(
                'id', tw.id, 'address', tw.address, 'display_label', tw.display_label,
                'sync_status', tw.sync_status, 'last_synced_at', tw.last_synced_at,
                'history_complete', tw.history_complete
              ) as tracked_wallet
       from public.watchlists wl
       join public.tracked_wallets tw on tw.id = wl.wallet_id
       where wl.user_id = $1
       order by wl.created_at desc`,
      [user.id],
    );
    return NextResponse.json({ wallets });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load watchlist.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
