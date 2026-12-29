import type { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { queryOne } from "@/lib/db/neon";

export type AppUser = {
  id: string;
  handle: string | null;
  display_name: string | null;
  wallet_address: string;
};

function sessionToken(request: NextRequest): string | null {
  const cookie = request.cookies.get("ta_session")?.value;
  if (cookie) return cookie;
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) {
    return authorization.slice("Bearer ".length).trim() || null;
  }
  return null;
}

export async function getRequestUser(request: NextRequest): Promise<AppUser | null> {
  const token = sessionToken(request);
  if (!token || token.length < 32 || token.length > 256) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  try {
    return await queryOne<AppUser>(
      `select p.id, p.handle, p.display_name, s.wallet_address
       from public.wallet_sessions s
       join public.profiles p on p.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()
       limit 1`,
      [tokenHash],
    );
  } catch {
    return null;
  }
}
