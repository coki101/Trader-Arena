import type { NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { getAdminSupabase } from "@/lib/supabase/admin";

export async function getRequestUser(request: NextRequest): Promise<User | null> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) return null;

  try {
    const { data, error } = await getAdminSupabase().auth.getUser(token);
    if (error || !data.user) return null;
    return data.user;
  } catch {
    return null;
  }
}
