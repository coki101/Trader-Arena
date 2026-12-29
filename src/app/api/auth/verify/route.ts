import { createHash, randomBytes } from "node:crypto";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { queryOne, withTransaction } from "@/lib/db/neon";
import { env } from "@/env";

const schema = z.object({
  message: z.string().min(80).max(4096),
  signature: z.string().min(80).max(256),
});

function trustedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return origin === new URL(env.NEXT_PUBLIC_APP_URL).origin;
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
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
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid signed wallet message." }, { status: 400 });
  }

  try {
    const challenge = await queryOne<{ wallet_address: string; nonce: string; message: string }>(
      `select wallet_address, nonce, message
       from public.wallet_auth_challenges
       where message = $1 and consumed_at is null and expires_at > now()
       limit 1`,
      [parsed.data.message],
    );
    if (!challenge) {
      return NextResponse.json({ error: "Wallet challenge expired or already used. Try again." }, { status: 401 });
    }

    let signature: Uint8Array;
    let publicKey: Uint8Array;
    try {
      signature = Buffer.from(parsed.data.signature, "base64");
      publicKey = bs58.decode(challenge.wallet_address);
    } catch {
      return NextResponse.json({ error: "Signature or wallet address encoding is invalid." }, { status: 400 });
    }
    const messageBytes = new TextEncoder().encode(challenge.message);
    if (signature.length !== nacl.sign.signatureLength ||
        publicKey.length !== nacl.sign.publicKeyLength ||
        !nacl.sign.detached.verify(messageBytes, signature, publicKey)) {
      return NextResponse.json({ error: "Wallet signature verification failed." }, { status: 401 });
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const user = await withTransaction(async (client) => {
      const consumed = await client.query(
        `update public.wallet_auth_challenges
         set consumed_at = now()
         where nonce = $1 and message = $2 and consumed_at is null and expires_at > now()
         returning wallet_address`,
        [challenge.nonce, challenge.message],
      );
      if (!consumed.rows[0]) throw new Error("Wallet challenge was already consumed.");

      // Serialize sign-ins for this address, then reject ambiguous legacy associations.
      await client.query(
        "select pg_advisory_xact_lock(hashtextextended($1, 0))",
        [challenge.wallet_address],
      );
      const linked = await client.query(
        `select p.id, p.handle, p.display_name
         from public.connected_wallets cw
         join public.profiles p on p.id = cw.user_id
         where cw.wallet_address = $1
         order by cw.created_at asc
         limit 2
         for update of p`,
        [challenge.wallet_address],
      );
      if (linked.rows.length > 1) {
        throw Object.assign(
          new Error("This wallet is linked to multiple Trader Arena accounts. Merge the duplicate wallet associations before signing in."),
          { status: 409 },
        );
      }

      let profile = linked.rows[0] as { id: string; handle: string | null; display_name: string | null } | undefined;
      if (!profile) {
        const handle = "trader_" + randomBytes(5).toString("hex");
        const inserted = await client.query(
          `insert into public.profiles(handle, display_name)
           values ($1, 'Trader')
           returning id, handle, display_name`,
          [handle],
        );
        profile = inserted.rows[0] as typeof profile;
        await client.query(
          `insert into public.connected_wallets(user_id, wallet_address, provider, verified_at)
           values ($1, $2, 'wallet-standard', now())`,
          [profile!.id, challenge.wallet_address],
        );
      }

      await client.query("delete from public.wallet_sessions where user_id = $1 and expires_at < now()", [profile!.id]);
      await client.query(
        `insert into public.wallet_sessions(user_id, wallet_address, token_hash, expires_at)
         values ($1, $2, $3, now() + interval '30 days')`,
        [profile!.id, challenge.wallet_address, tokenHash],
      );
      return { ...profile!, wallet_address: challenge.wallet_address };
    });

    const response = NextResponse.json({ user }, { headers: { "cache-control": "no-store" } });
    response.cookies.set("ta_session", rawToken, cookieOptions());
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wallet authentication failed.";
    const status = (error as { status?: number }).status ?? 503;
    return NextResponse.json({ error: message }, { status });
  }
}
