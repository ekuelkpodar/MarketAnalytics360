import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { getBrowserSupabase } from "./supabase/browser";

export interface AppUser {
  name: string;
  email: string;
}

const DEMO_KEY = "ma360_user";
const DEMO_EVENT = "ma360-demo-session";

// The demo session lives in localStorage; these let React read it as an external store.
function subscribeDemo(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(DEMO_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(DEMO_EVENT, onChange);
  };
}
function readDemo(): string | null {
  try {
    return window.localStorage.getItem(DEMO_KEY);
  } catch {
    return null;
  }
}
function writeDemo(value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(DEMO_KEY);
    else window.localStorage.setItem(DEMO_KEY, value);
  } catch {
    // storage unavailable: the session will not survive a reload
  }
  window.dispatchEvent(new Event(DEMO_EVENT));
}
function parseDemo(raw: string | null): AppUser | null {
  if (!raw) return null;
  try {
    const u = JSON.parse(raw);
    return typeof u?.name === "string" ? { name: u.name, email: typeof u.email === "string" ? u.email : "" } : null;
  } catch {
    return null;
  }
}

/**
 * The current session. With Supabase configured this is a real, verified account. Without it
 * the app is in demo mode: a display name kept in this browser, with no verification.
 */
export function useSession() {
  const supabase = getBrowserSupabase();
  const mode: "supabase" | "demo" = supabase ? "supabase" : "demo";

  const demoRaw = useSyncExternalStore(subscribeDemo, readDemo, () => null);
  const demoUser = useMemo(() => parseDemo(demoRaw), [demoRaw]);
  const [account, setAccount] = useState<AppUser | null>(null);

  useEffect(() => {
    if (!supabase) return;
    // A leftover demo session must not look like a signed-in account.
    writeDemo(null);
    const toUser = (u: { email?: string | null } | null | undefined): AppUser | null =>
      u ? { name: u.email?.split("@")[0] ?? "Account", email: u.email ?? "" } : null;
    supabase.auth.getUser().then(({ data }) => setAccount(toUser(data.user)));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setAccount(toUser(session?.user)));
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  const startDemo = useCallback((u: AppUser) => writeDemo(JSON.stringify(u)), []);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
      setAccount(null);
    } else {
      writeDemo(null);
    }
  }, [supabase]);

  return { mode, user: supabase ? account : demoUser, startDemo, signOut };
}
