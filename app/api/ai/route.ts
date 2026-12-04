import { NextResponse } from "next/server";
import { z } from "zod";
import { readAiConfig, runCompletion } from "../../../lib/server/openrouter";
import { allowRequest } from "../../../lib/server/rateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  systemPrompt: z.string().min(1).max(4000),
  userPrompt: z.string().min(1).max(60000),
  temperature: z.number().min(0).max(2).optional()
});

const REQUESTS_PER_MINUTE = 20;

/** Reports whether AI is configured. Never returns the key. */
export async function GET() {
  const config = readAiConfig();
  return NextResponse.json({ configured: Boolean(config), model: config?.model ?? null });
}

export async function POST(request: Request) {
  const config = readAiConfig();
  if (!config) {
    return NextResponse.json(
      { error: "AI is not configured. Set OPENROUTER_API_KEY and OPENROUTER_MODEL on the server." },
      { status: 503 }
    );
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowRequest(ip, REQUESTS_PER_MINUTE, 60_000)) {
    return NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  try {
    const content = await runCompletion(config, parsed.data);
    return NextResponse.json({ content, model: config.model });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "AI request failed." }, { status: 502 });
  }
}
