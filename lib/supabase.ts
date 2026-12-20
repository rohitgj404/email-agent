import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "./env";

let cached: SupabaseClient | null = null;
let cachedKey = "";

export function getSupabase(): SupabaseClient {
  const env = getEnv();
  if (!env.supabaseUrl || !env.supabaseServiceKey) {
    throw new Error("Supabase is not configured.");
  }
  const key = `${env.supabaseUrl}|${env.supabaseServiceKey}`;
  if (!cached || cachedKey !== key) {
    cached = createClient(env.supabaseUrl, env.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    cachedKey = key;
  }
  return cached;
}
