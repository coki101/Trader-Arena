import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, hasSupabaseAdminConfig } from "@/env";

let singleton: SupabaseClient | null = null;

export function getAdminSupabase(): SupabaseClient {
  if (!hasSupabaseAdminConfig) {
    throw new Error("Supabase server credentials are not configured.");
  }
  if (!singleton) {
    singleton = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL!,
      env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      },
    );
  }
  return singleton;
}
