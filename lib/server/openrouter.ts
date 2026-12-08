// Server-only. The OpenRouter key is read from the environment and never reaches the browser.

export interface AiConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export function readAiConfig(env: Record<string, string | undefined> = process.env): AiConfig | null {
  const apiKey = env.OPENROUTER_API_KEY?.trim();
  const model = env.OPENROUTER_MODEL?.trim();
  if (!apiKey || !model) return null;
  return {
    apiKey,
    model,
    baseUrl: (env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1").replace(/\/+$/, "")
  };
}

export interface CompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}

export const MAX_OUTPUT_TOKENS = 2000;

export async function runCompletion(config: AiConfig, req: CompletionRequest): Promise<string> {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
      "X-Title": "Market 360"
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: req.systemPrompt },
        { role: "user", content: req.userPrompt }
      ],
      temperature: req.temperature,
      max_tokens: MAX_OUTPUT_TOKENS
    })
  });

  if (!response.ok) {
    // Log upstream detail on the server only; it can echo request content.
    console.error("OpenRouter request failed", response.status, await response.text().catch(() => ""));
    throw new Error(`The AI provider returned an error (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content) {
    throw new Error("The AI provider returned no content.");
  }
  return content;
}
