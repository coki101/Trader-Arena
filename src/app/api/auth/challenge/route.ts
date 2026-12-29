import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSignInMessage } from "@solana/wallet-standard-util";
import { z } from "zod";
import { query } from "@/lib/db/neon";
import { env } from "@/env";
import { isSolanaAddress } from "@/modules/wallets/address";

const schema = z.object({ address: z.string().trim().min(32).max(44) });

function trustedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return origin === new URL(env.NEXT_PUBLIC_APP_URL).origin;
}

export async function POST(request: NextRequest) {
  if (!trustedOrigin(request)) {
    return NextResponse.json({ error: "Origin is not allowed." }, { status: 403 });
  }
  let body: unknown;
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success || !isSolanaAddress(parsed.data.address)) {
    return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
  }

  try {
    const nonce = randomBytes(24).toString("hex");
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + 5 * 60 * 1000);
    const messageBytes = createSignInMessage({
      domain: new URL(env.NEXT_PUBLIC_APP_URL).host,
      address: parsed.data.address,
      statement: "Sign in to Trader Arena. No blockchain transaction will be sent.",
      uri: env.NEXT_PUBLIC_APP_URL,
      version: "1",
      nonce,
      issuedAt: issuedAt.toISOString(),
      expirationTime: expiresAt.toISOString(),
    });
    const message = new TextDecoder().decode(messageBytes);
    await query("delete from public.wallet_auth_challenges where expires_at < now() or consumed_at is not null");
    await query(
      `insert into public.wallet_auth_challenges(wallet_address, nonce, message, expires_at)
       values ($1, $2, $3, $4)`,
      [parsed.data.address, nonce, message, expiresAt.toISOString()],
    );
    return NextResponse.json({ message }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create wallet challenge.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
