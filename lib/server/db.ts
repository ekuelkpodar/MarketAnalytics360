import { Pool } from "pg";

// Server-only. Returns null when no database is configured, so the app still runs without one.
let pool: Pool | null = null;

export function getPool(): Pool | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!pool) {
    // Supabase signs its database certificates with its own CA. Put that certificate (PEM
    // text) in DATABASE_CA_CERT to get an encrypted, verified connection.
    const ca = process.env.DATABASE_CA_CERT?.trim();
    pool = new Pool({ connectionString: url, max: 5, ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}) });
  }
  return pool;
}

export interface Queryable {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }>;
}
