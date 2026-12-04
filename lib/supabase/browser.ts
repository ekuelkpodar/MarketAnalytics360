import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readSupabaseConfig } from "./config";

let client: SupabaseClient | null = null;

/** The browser Supabase client, or null when Supabase is not configured (demo mode). */
export function getBrowserSupabase(): SupabaseClient | null {
  const config = readSupabaseConfig();
  if (!config) return null;
  if (!client) client = createBrowserClient(config.url, config.key);
  return client;
}
