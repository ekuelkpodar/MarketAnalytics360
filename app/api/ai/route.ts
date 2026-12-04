import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, getAuthState } from "../../../lib/server/auth";
import { readAiConfig, runCompletion } from "../../../lib/server/openrouter";
import { allowRequest } from "../../../lib/server/rateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  systemPrompt: z.string().min(1).max(4000),
  userPrompt: z.string().min(1).max(60000),
  temperature: z.number().min(0).max(2).optional()
});

const REQUESTS_PER_MINUTE = 20;

/**
 * Who may call the model:
 * - With Supabase configured, only signed-in users.
 * - In demo mode (no Supabase), anyone, but only outside production. A production deployment
 *   without sign-in must opt in with ALLOW_UNAUTHENTICATED_AI=true.
 */
function demoAiAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_UNAUTHENTICATED_AI === "true";
}

/** Reports whether AI is usable by this caller. Never returns the key. */
export async function GET() {
  const config = readAiConfig();
  const auth = await getAuthState();
  const signInRequired = auth.mode === "supabase";
  const blocked = auth.mode === "demo" ? !demoAiAllowed() : false;
  return NextResponse.json({
    configured: Boolean(config) && !blocked,
    model: config?.model ?? null,
    signInRequired,
    signedIn: Boolean(auth.user)
  });
}

export async function POST(request: Request) {
  const config = readAiConfig();
  if (!config) {
    return NextResponse.json(
      { error: "AI is not configured. Set OPENROUTER_API_KEY and OPENROUTER_MODEL on the server." },
      { status: 503 }
    );
  }

  const auth = await getAuthState();
  if (auth.mode === "supabase" && !auth.user) {
    return NextResponse.json({ error: "Sign in to use AI features." }, { status: 401 });
  }
  if (auth.mode === "demo" && !demoAiAllowed()) {
    return NextResponse.json({ error: "AI is disabled until sign-in is configured on this deployment." }, { status: 503 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const limitKey = auth.user ? `user:${auth.user.id}` : `ip:${ip}`;
  if (!allowRequest(limitKey, REQUESTS_PER_MINUTE, 60_000)) {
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
    // Sizes only; prompt and output text are not stored.
    await audit(auth.user?.id ?? "anonymous", "ai.request", config.model, {
      promptChars: parsed.data.userPrompt.length,
      outputChars: content.length
    });
    return NextResponse.json({ content, model: config.model });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "AI request failed." }, { status: 502 });
  }
}
