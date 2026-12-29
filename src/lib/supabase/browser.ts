import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv, hasSupabasePublicConfig } from "@/env.public";

let singleton: SupabaseClient | null = null;

export function getBrowserSupabase(): SupabaseClient | null {
  if (!hasSupabasePublicConfig) return null;
  if (!singleton) {
    singleton = createClient(
      publicEnv.supabaseUrl,
      publicEnv.supabaseAnonKey,
    );
  }
  return singleton;
}
