// Supabase project settings. Both values are public by design: the publishable key only
// identifies the project, and row level security decides what it can reach.
// The literal process.env.NEXT_PUBLIC_* references are required for Next.js to inline them.

export interface SupabaseConfig {
  url: string;
  key: string;
}

export function readSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim();
  return url && key ? { url, key } : null;
}
