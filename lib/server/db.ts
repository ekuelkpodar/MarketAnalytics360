import { Pool } from "pg";

// Server-only. Returns null when no database is configured, so the app still runs without one.
let pool: Pool | null = null;

export function getPool(): Pool | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!pool) pool = new Pool({ connectionString: url, max: 5 });
  return pool;
}

export interface Queryable {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}
