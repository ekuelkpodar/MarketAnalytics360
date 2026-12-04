import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabase } from "./supabase/browser";

export interface AppUser {
  name: string;
  email: string;
}

const DEMO_KEY = "ma360_user";

/**
 * The current session. With Supabase configured this is a real, verified account. Without it
 * the app is in demo mode: a display name kept in this browser, with no verification.
 */
export function useSession() {
  const supabase = getBrowserSupabase();
  const mode: "supabase" | "demo" = supabase ? "supabase" : "demo";
  const [user, setUser] = useState<AppUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!supabase) {
      try {
        const stored = localStorage.getItem(DEMO_KEY);
        if (stored) setUser(JSON.parse(stored));
      } catch {
        setUser(null);
      }
      setReady(true);
      return;
    }
    // A leftover demo session must not look like a signed-in account.
    try {
      localStorage.removeItem(DEMO_KEY);
    } catch {
      // storage unavailable
    }
    const toUser = (u: { email?: string | null } | null | undefined): AppUser | null =>
      u ? { name: u.email?.split("@")[0] ?? "Account", email: u.email ?? "" } : null;
    supabase.auth.getUser().then(({ data }) => {
      setUser(toUser(data.user));
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUser(toUser(session?.user)));
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  const startDemo = useCallback((u: AppUser) => {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(u));
    } catch {
      // continue without saving
    }
    setUser(u);
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    else {
      try {
        localStorage.removeItem(DEMO_KEY);
      } catch {
        // ignore
      }
    }
    setUser(null);
  }, [supabase]);

  return { mode, user, ready, startDemo, signOut };
}
