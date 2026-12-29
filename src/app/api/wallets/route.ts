import { NextRequest, NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/auth/request-user";

export async function GET(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  try {
    const { data, error } = await getAdminSupabase()
      .from("watchlists")
      .select("created_at,tracked_wallet:tracked_wallets(id,address,display_label,sync_status,last_synced_at,history_complete)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) throw new Error(error.message);
    return NextResponse.json({ wallets: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load watchlist.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
