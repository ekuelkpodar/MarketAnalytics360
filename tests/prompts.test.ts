import { describe, expect, it } from "vitest";
import { getIndustriesList, getIndustryData, missingSections } from "../lib/dataLoader";
import { agentPresets, buildAgentSystemPrompt, buildAgentUserPrompt, parseAgentOutput, runMultiAgent } from "../lib/agents";
import { buildIndustryContext, GROUNDING_RULES } from "../lib/prompts";

const full = getIndustryData("automotive")!;
const sparse = getIndustryData(getIndustriesList().find((i) => missingSections(getIndustryData(i.id)!).length === 4)!.id)!;

describe("prompts", () => {
  it("never tells the model to fabricate", () => {
    const text = (GROUNDING_RULES + agentPresets.map(buildAgentSystemPrompt).join("\n")).toLowerCase();
    expect(text).not.toMatch(/fabricate|plausible example|make up/);
    expect(text).toContain("do not invent");
  });

  it("names missing sections instead of sending placeholders", () => {
    const ctx = JSON.parse(buildIndustryContext(sparse));
    expect(ctx.notAvailable).toEqual(["demographics", "macro", "indicators", "riskProfile"]);
    expect(ctx.demographics).toBeUndefined();
    expect(JSON.parse(buildIndustryContext(full)).notAvailable).toEqual([]);
  });
});

describe("agents", () => {
  it("gives every agent the industry profile and its own focus", () => {
    const user = buildAgentUserPrompt(full, "Executive");
    expect(user).toContain(full.industry.name);
    expect(user).toContain("Audience: Executive");
    agentPresets.forEach((a) => expect(buildAgentSystemPrompt(a)).toContain(a.focus));
  });

  it("parses structured output, with or without code fences", () => {
    const json = '{"summary":"s","findings":[{"claim":"c","basis":"inference"}],"unknowns":["u"]}';
    expect(parseAgentOutput(json)?.findings[0].basis).toBe("inference");
    expect(parseAgentOutput("```json\n" + json + "\n```")?.summary).toBe("s");
    expect(parseAgentOutput("not json")).toBeUndefined();
    expect(parseAgentOutput('{"findings":[]}')).toBeUndefined();
  });

  it("returns structured, raw and failed results side by side", async () => {
    const replies: Record<string, () => Promise<string>> = {
      analyst: async () => '{"summary":"ok","findings":[],"unknowns":[]}',
      risk: async () => {
        throw new Error("boom");
      }
    };
    const calls: string[] = [];
    const results = await runMultiAgent(agentPresets, full, "Analyst", async (req) => {
      const agent = agentPresets.find((a) => req.systemPrompt.startsWith(a.systemPrompt))!;
      calls.push(req.userPrompt);
      return (replies[agent.id] ?? (async () => "plain text"))();
    });
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    expect(byId.analyst.output?.summary).toBe("ok");
    expect(byId.risk.error).toBe("boom");
    expect(byId.strategist.raw).toBe("plain text");
    expect(calls.every((c) => c.includes(full.industry.name))).toBe(true);
  });
});
