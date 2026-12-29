import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, hasSupabasePublicConfig } from "@/env";

let singleton: SupabaseClient | null = null;

export function getBrowserSupabase(): SupabaseClient | null {
  if (!hasSupabasePublicConfig) return null;
  if (!singleton) {
    singleton = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL!,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }
  return singleton;
}
