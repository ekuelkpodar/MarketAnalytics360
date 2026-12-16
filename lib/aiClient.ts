// Browser-side client for the server AI proxy at /api/ai. No API key is handled in the browser.
import { Evidence } from "./evidence";

export interface AiStatus {
  configured: boolean;
  model: string | null;
  /** True when the deployment has real accounts and AI needs a signed-in user. */
  signInRequired?: boolean;
  signedIn?: boolean;
}

export interface AiRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  /** Ask the server to add the official data it holds for this industry and the wider economy. */
  industryId?: string;
  /** Ask the server to add the figures it holds for these countries (ISO3 codes, at most five). */
  countries?: string[];
  /** Ask the server to add the research engines' outputs (regimes, industry regime evidence, simulated portfolios). */
  research?: boolean;
}

export interface AiAnswer {
  content: string;
  /** The official data the server gave the model; empty when none is on file. */
  evidence: Evidence[];
  /** Source ids the answer cites that were not supplied. */
  unknownCitations: string[];
}

export async function getAiStatus(): Promise<AiStatus> {
  try {
    const res = await fetch("/api/ai");
    if (!res.ok) return { configured: false, model: null };
    return (await res.json()) as AiStatus;
  } catch {
    return { configured: false, model: null };
  }
}

export async function runAi(request: AiRequest): Promise<string> {
  return (await runAiWithSources(request)).content;
}

export async function runAiWithSources(request: AiRequest): Promise<AiAnswer> {
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request)
  });
  const data = (await res.json().catch(() => null)) as (Partial<AiAnswer> & { error?: string }) | null;
  if (!res.ok || !data?.content) {
    throw new Error(data?.error ?? `AI request failed (HTTP ${res.status}).`);
  }
  return { content: data.content, evidence: data.evidence ?? [], unknownCitations: data.unknownCitations ?? [] };
}

/** Earlier versions kept the OpenRouter key in localStorage. Remove any that is still there. */
export function clearLegacyBrowserKey() {
  try {
    ["openrouter_api_key", "openrouter_base_url", "openrouter_model"].forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // storage unavailable
  }
}
