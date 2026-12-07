import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAiConfig } from "../lib/server/openrouter";
import { allowRequest, resetRateLimit } from "../lib/server/rateLimit";
import { GET, POST } from "../app/api/ai/route";

const post = (body: unknown, ip = "1.1.1.1") =>
  POST(
    new Request("http://localhost/api/ai", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: typeof body === "string" ? body : JSON.stringify(body)
    })
  );

describe("readAiConfig", () => {
  it("needs both a key and a model", () => {
    expect(readAiConfig({})).toBeNull();
    expect(readAiConfig({ OPENROUTER_API_KEY: "k" })).toBeNull();
    expect(readAiConfig({ OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "m" })).toEqual({
      apiKey: "k",
      model: "m",
      baseUrl: "https://openrouter.ai/api/v1"
    });
  });
});

describe("rate limit", () => {
  it("blocks after the limit and recovers after the window", () => {
    resetRateLimit();
    expect(allowRequest("a", 2, 1000, 0)).toBe(true);
    expect(allowRequest("a", 2, 1000, 1)).toBe(true);
    expect(allowRequest("a", 2, 1000, 2)).toBe(false);
    expect(allowRequest("b", 2, 1000, 2)).toBe(true);
    expect(allowRequest("a", 2, 1000, 1500)).toBe(true);
  });
});

describe("/api/ai", () => {
  beforeEach(() => {
    resetRateLimit();
    vi.stubEnv("OPENROUTER_API_KEY", "secret-key");
    vi.stubEnv("OPENROUTER_MODEL", "vendor/model");
    vi.stubEnv("OPENROUTER_BASE_URL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reports configuration without exposing the key", async () => {
    const body = await (await GET()).json();
    expect(body).toEqual({ configured: true, model: "vendor/model", signInRequired: false, signedIn: false });
    expect(JSON.stringify(body)).not.toContain("secret-key");
  });

  it("returns 503 when not configured", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect((await GET().then((r) => r.json())).configured).toBe(false);
    expect((await post({ systemPrompt: "s", userPrompt: "u" })).status).toBe(503);
  });

  it("rejects malformed and oversized requests", async () => {
    expect((await post("not json")).status).toBe(400);
    expect((await post({ systemPrompt: "s" })).status).toBe(400);
    expect((await post({ systemPrompt: "s", userPrompt: "x".repeat(60001) })).status).toBe(400);
  });

  it("forwards to the provider with the server key and fixed model", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "hello" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    // A client-supplied model or key is ignored.
    const res = await post({ systemPrompt: "s", userPrompt: "u", model: "other/model", apiKey: "client" });
    expect(await res.json()).toEqual({ content: "hello", model: "vendor/model", evidence: [], unknownCitations: [] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe("vendor/model");
    expect(sent.max_tokens).toBeGreaterThan(0);
  });

  it("hides upstream error detail from the client", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("upstream says secret-key is bad", { status: 401 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post({ systemPrompt: "s", userPrompt: "u" });
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("secret-key");
  });

  it("rate limits per client", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }))));
    const statuses = [];
    for (let i = 0; i < 21; i++) statuses.push((await post({ systemPrompt: "s", userPrompt: "u" }, "9.9.9.9")).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
