import { z } from "zod";
import { runAi } from "./aiClient";
import { IndustryDataBundle } from "./domainTypes";
import { buildIndustryContext, GROUNDING_RULES } from "./prompts";

export interface AgentConfig {
  id: string;
  title: string;
  focus: string;
  systemPrompt: string;
  temperature?: number;
}

export const agentPresets: AgentConfig[] = [
  {
    id: "analyst",
    title: "Industry analyst",
    focus: "Explain fundamentals",
    systemPrompt: "You are an industry analyst. Explain how this industry makes money and what drives it."
  },
  {
    id: "indicators",
    title: "Indicator analyst",
    focus: "What to measure",
    systemPrompt:
      "You are a quantitative analyst. Explain which of the supplied indicators matter most and what data would be needed to measure them. Do not produce numeric estimates or forecasts."
  },
  {
    id: "strategist",
    title: "Strategist",
    focus: "Explore options",
    systemPrompt: "You are a strategist. Lay out strategic options that follow from the supplied profile."
  },
  {
    id: "risk",
    title: "Risk officer",
    focus: "Map vulnerabilities",
    systemPrompt: "You are a risk officer. Map vulnerabilities and mitigations from the supplied profile."
  },
  {
    id: "editor",
    title: "Editor",
    focus: "Brief for leadership",
    systemPrompt: "You are an editor. Write a short leadership brief from the supplied profile."
  }
];

export const agentOutputSchema = z.object({
  summary: z.string(),
  findings: z.array(z.object({ claim: z.string(), basis: z.enum(["provided-data", "inference"]) })).default([]),
  unknowns: z.array(z.string()).default([])
});
export type AgentOutput = z.infer<typeof agentOutputSchema>;

export interface AgentResult {
  id: string;
  title: string;
  focus: string;
  /** Structured output when the model followed the format. */
  output?: AgentOutput;
  /** Raw text when it did not. */
  raw?: string;
  error?: string;
}

const OUTPUT_FORMAT = `Respond with JSON only, no code fences, in this shape:
{"summary": "2-4 sentences", "findings": [{"claim": "...", "basis": "provided-data" | "inference"}], "unknowns": ["what could not be answered from the context"]}`;

export function buildAgentSystemPrompt(agent: AgentConfig): string {
  return `${agent.systemPrompt}\nYour focus: ${agent.focus}.\n\n${GROUNDING_RULES}\n\n${OUTPUT_FORMAT}`;
}

export function buildAgentUserPrompt(bundle: IndustryDataBundle, viewMode: string): string {
  return `Audience: ${viewMode}.\n\nIndustry context:\n${buildIndustryContext(bundle)}`;
}

export function parseAgentOutput(raw: string): AgentOutput | undefined {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    const parsed = agentOutputSchema.safeParse(JSON.parse(cleaned));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export async function runMultiAgent(
  agents: AgentConfig[],
  bundle: IndustryDataBundle,
  viewMode: string,
  run: typeof runAi = runAi
): Promise<AgentResult[]> {
  const userPrompt = buildAgentUserPrompt(bundle, viewMode);
  return Promise.all(
    agents.map(async (agent) => {
      const base = { id: agent.id, title: agent.title, focus: agent.focus };
      try {
        const raw = await run({
          systemPrompt: buildAgentSystemPrompt(agent),
          userPrompt,
          temperature: agent.temperature,
          industryId: bundle.industry.id
        });
        const output = parseAgentOutput(raw);
        return output ? { ...base, output } : { ...base, raw };
      } catch (err) {
        return { ...base, error: err instanceof Error ? err.message : "Unknown error" };
      }
    })
  );
}
