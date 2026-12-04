import { createServerSupabase } from "../supabase/server";
import { getPool } from "./db";

export type Role = "viewer" | "analyst" | "admin";

export interface SessionUser {
  id: string;
  email: string | null;
  role: Role;
}

export type AuthState =
  /** Supabase is not configured: the app is in demo mode and has no real accounts. */
  | { mode: "demo"; user: null }
  | { mode: "supabase"; user: SessionUser | null };

/**
 * The signed-in user for this request. The token is verified with Supabase (getUser), not
 * just read from the cookie. Role comes from the profiles table; without a database, or
 * before the profile exists, the user is a viewer.
 */
export async function getAuthState(): Promise<AuthState> {
  const supabase = await createServerSupabase();
  if (!supabase) return { mode: "demo", user: null };
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { mode: "supabase", user: null };

  let role: Role = "viewer";
  const pool = getPool();
  if (pool) {
    try {
      const { rows } = await pool.query("select role from profiles where id = $1", [data.user.id]);
      if (rows[0]?.role) role = rows[0].role;
    } catch (err) {
      console.error("profile lookup failed; treating user as viewer", err);
    }
  }
  return { mode: "supabase", user: { id: data.user.id, email: data.user.email ?? null, role } };
}

/** Best-effort audit entry. A logging failure never blocks the request. */
export async function audit(actor: string, action: string, entity: string, detail: Record<string, unknown> = {}) {
  const pool = getPool();
  if (!pool) return;
  try {
    await pool.query("insert into audit_log (actor, action, entity, detail) values ($1, $2, $3, $4)", [
      actor,
      action,
      entity,
      JSON.stringify(detail)
    ]);
  } catch (err) {
    console.error("audit log write failed", err);
  }
}
