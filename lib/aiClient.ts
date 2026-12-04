// Browser-side client for the server AI proxy at /api/ai. No API key is handled in the browser.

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
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request)
  });
  const data = (await res.json().catch(() => null)) as { content?: string; error?: string } | null;
  if (!res.ok || !data?.content) {
    throw new Error(data?.error ?? `AI request failed (HTTP ${res.status}).`);
  }
  return data.content;
}

/** Earlier versions kept the OpenRouter key in localStorage. Remove any that is still there. */
export function clearLegacyBrowserKey() {
  try {
    ["openrouter_api_key", "openrouter_base_url", "openrouter_model"].forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // storage unavailable
  }
}
