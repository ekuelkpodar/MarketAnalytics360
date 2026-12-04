import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimit } from "../lib/server/rateLimit";

// Stand-in for the per-request Supabase client. `current` is what getUser() resolves to;
// null means Supabase is not configured at all (demo mode).
let current: { user: { id: string; email: string } | null } | null = null;
vi.mock("../lib/supabase/server", () => ({
  createServerSupabase: async () =>
    current && {
      auth: { getUser: async () => ({ data: { user: current!.user }, error: current!.user ? null : new Error("no session") }) }
    }
}));

import { GET, POST } from "../app/api/ai/route";
import { readSupabaseConfig } from "../lib/supabase/config";

const post = (ip = "1.1.1.1") =>
  POST(
    new Request("http://localhost/api/ai", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ systemPrompt: "s", userPrompt: "u" })
    })
  );

describe("AI route access", () => {
  beforeEach(() => {
    resetRateLimit();
    current = null;
    vi.stubEnv("OPENROUTER_API_KEY", "k");
    vi.stubEnv("OPENROUTER_MODEL", "vendor/model");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }))));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects signed-out callers when Supabase is configured, without calling the model", async () => {
    current = { user: null };
    const res = await post();
    expect(res.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    expect(await (await GET()).json()).toMatchObject({ configured: true, signInRequired: true, signedIn: false });
  });

  it("serves signed-in users and rate limits per user, not per address", async () => {
    current = { user: { id: "user-1", email: "a@example.com" } };
    expect(await (await GET()).json()).toMatchObject({ signInRequired: true, signedIn: true });
    const statuses = [];
    for (let i = 0; i < 21; i++) statuses.push((await post(`10.0.0.${i}`)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
    expect(statuses[20]).toBe(429);
    current = { user: { id: "user-2", email: "b@example.com" } };
    expect((await post("10.0.0.1")).status).toBe(200);
  });

  it("disables AI in production demo mode unless explicitly allowed", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await post()).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect((await (await GET()).json()).configured).toBe(false);
    vi.stubEnv("ALLOW_UNAUTHENTICATED_AI", "true");
    expect((await post()).status).toBe(200);
  });
});

describe("readSupabaseConfig", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("needs a URL and a key, and accepts the older anon key name", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(readSupabaseConfig()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    expect(readSupabaseConfig()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    expect(readSupabaseConfig()).toEqual({ url: "https://x.supabase.co", key: "anon" });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pub");
    expect(readSupabaseConfig()?.key).toBe("pub");
  });
});
