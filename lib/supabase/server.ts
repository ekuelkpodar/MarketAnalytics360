import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { readSupabaseConfig } from "./config";

/** A Supabase client bound to this request's cookies. Create one per request; never share. */
export async function createServerSupabase(): Promise<SupabaseClient | null> {
  const config = readSupabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called where cookies are read-only (a Server Component). proxy.ts refreshes
          // the session, so this is safe to ignore.
        }
      }
    }
  });
}
