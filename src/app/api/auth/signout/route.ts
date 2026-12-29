import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db/neon";
import { env } from "@/env";

export async function POST(request: NextRequest) {
  const token = request.cookies.get("ta_session")?.value;
  if (token) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await query("delete from public.wallet_sessions where token_hash = $1", [tokenHash]);
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set("ta_session", "", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
