import { NextResponse } from "next/server";
import { z } from "zod";
import { getIndustryData } from "../../../lib/dataLoader";
import { Evidence, EVIDENCE_RULES, renderEvidence, unknownCitations, WORLD_EVIDENCE_RULES } from "../../../lib/evidence";
import { audit, getAuthState } from "../../../lib/server/auth";
import { getPool } from "../../../lib/server/db";
import { collectEvidence, collectResearchEvidence, collectWorldEvidence } from "../../../lib/server/evidence";
import { RESEARCH_EVIDENCE_RULES } from "../../../lib/researchEvidence";
import { readAiConfig, runCompletion } from "../../../lib/server/openrouter";
import { allowRequest } from "../../../lib/server/rateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  systemPrompt: z.string().min(1).max(4000),
  userPrompt: z.string().min(1).max(60000),
  temperature: z.number().min(0).max(2).optional(),
  /** When set, the server adds official data on file for this industry and the wider economy. */
  industryId: z.string().min(1).max(100).optional(),
  /** When set, the server adds the figures on file for these countries. */
  countries: z.array(z.string().regex(/^[A-Z]{3}$/)).min(1).max(5).optional(),
  /** When set, the server adds the research engines' outputs (regimes, industry evidence, simulated portfolios). */
  research: z.boolean().optional()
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

  // Official data is read on the server, so the browser cannot alter what the model is told is official.
  let evidence: Evidence[] = [];
  const pool = getPool();
  const { industryId, countries, research, ...prompts } = parsed.data;
  if (research && pool) {
    evidence = await collectResearchEvidence(pool, industryId && getIndustryData(industryId) ? industryId : null).catch(() => []);
    if (evidence.length === 0) {
      return NextResponse.json({ error: "No research data is on file, so the question was not sent to the model." }, { status: 422 });
    }
  } else if (industryId && pool && getIndustryData(industryId)) {
    evidence = await collectEvidence(pool, industryId).catch(() => []);
  } else if (countries && pool) {
    evidence = await collectWorldEvidence(pool, countries).catch(() => []);
  }
  // A question about countries is answered from the data on file or not at all.
  if (countries && evidence.length === 0) {
    return NextResponse.json({ error: "No figures are on file for these countries, so the question was not sent to the model." }, { status: 422 });
  }
  const completion = evidence.length
    ? { ...prompts, systemPrompt: `${prompts.systemPrompt}\n\n${research ? RESEARCH_EVIDENCE_RULES : countries ? WORLD_EVIDENCE_RULES : EVIDENCE_RULES}`, userPrompt: `${prompts.userPrompt}\n\n${research ? renderEvidence(evidence).replace("Official data", "Research data") : renderEvidence(evidence)}` }
    : prompts;

  try {
    const content = await runCompletion(config, completion);
    // Sizes only; prompt and output text are not stored.
    await audit(auth.user?.id ?? "anonymous", "ai.request", config.model, {
      promptChars: completion.userPrompt.length,
      outputChars: content.length,
      evidenceItems: evidence.length
    });
    return NextResponse.json({ content, model: config.model, evidence, unknownCitations: unknownCitations(content, evidence) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "AI request failed." }, { status: 502 });
  }
}
