import { describe, expect, it } from "vitest";
import { briefToMarkdown, buildBrief } from "../lib/brief";
import { sharesOf } from "../lib/links";
import { WorldSummary } from "../lib/overview";
import { RiskMap, RiskRow } from "../lib/risk";

const summary: WorldSummary = {
  status: "ok",
  headlines: [
    { id: "weo_gdp_growth", label: "World growth", value: 3.1, format: "percent", period: "2026-01-01", frequency: "annual", previous: { value: 3.5, label: "in 2025" }, note: "", state: "forecast", indicator: "weo_gdp_growth" },
    { id: "policy_rate", label: "Typical policy rate", value: 4.25, format: "rate", period: "2026-11-01", frequency: "monthly", previous: { value: 4.25, label: "a year earlier" }, note: "", state: "derived", indicator: "policy_rate" },
    { id: "oil", label: "Oil", value: 90, format: "price", period: "2026-11-01", frequency: "monthly", previous: { value: 60, label: "a year earlier" }, note: "USD per bbl", state: "observed", indicator: null }
  ],
  breadth: [{ id: "inflation_rising", label: "Inflation higher than a year earlier", detail: "", frequency: "monthly", points: Array.from({ length: 13 }, (_, i) => ({ period: i === 0 ? "2025-11-01" : i === 1 ? "2025-12-01" : `2026-${String(i - 1).padStart(2, "0")}-01`, value: 40 + i, count: 30 })) }],
  regions: [],
  cycle: { year: 2026, points: [] },
  policy: [
    { iso3: "AAA", name: "Aland", rate: 4, period: "2026-11-01", lastMove: { period: "2026-11-01", change: 0.25 }, rises: 1, cuts: 0, yearChange: 0.25, stance: "raising" },
    { iso3: "BBB", name: "Bland", rate: 2, period: "2026-11-01", lastMove: { period: "2025-01-01", change: -0.5 }, rises: 0, cuts: 0, yearChange: 0, stance: "on hold" }
  ],
  changes: [
    { kind: "policy_rate", title: "Aland: policy rate raised to 4.00%", detail: "From 3.75%", period: "2026-11-01", size: 1, countryIso3: "AAA" },
    { kind: "commodity", title: "Coal up 30%", detail: "Over three months", period: "2026-11-01", size: 1 }
  ],
  datasets: []
};
const riskRow = (name: string, crossed: number, before: number | null): RiskRow => ({ iso3: name.slice(0, 3).toUpperCase(), name, region: null, incomeGroup: null, checks: [], crossed, made: 5, crossedBefore: before });
const risk: RiskMap = { status: "ok", columns: [], rows: [riskRow("Cland", 4, 2), riskRow("Dland", 2, 3), riskRow("Eland", 1, null)], datasets: [] };

describe("written brief", () => {
  const sections = buildBrief(summary, risk);
  const text = (id: string) => sections.find((s) => s.id === id)!.items.map((i) => i.text);

  it("states each figure with its period and its comparison", () => {
    expect(text("headline")).toEqual([
      "The IMF projects world growth of 3.1% in 2026, down from 3.5% in 2025.",
      "The middle policy rate across economies on file is 4.25% (Nov 2026), unchanged from a year earlier.",
      "Brent crude oil is at 90 US dollars a barrel (Nov 2026), up 50% on a year earlier."
    ]);
    expect(text("breadth")).toEqual(["Inflation higher than a year earlier: true of 52% of 30 reporting economies in Nov 2026, against 40% a year earlier."]);
  });

  it("counts central banks and names the newest month's moves only", () => {
    expect(text("policy")).toEqual([
      "Of 2 central banks on file, 1 is raising rates, none is cutting and 1 is on hold.",
      "Moves in Nov 2026: Aland +0.25 points to 4.00%."
    ]);
  });

  it("summarises the pressure checks and calls them mechanical", () => {
    expect(text("pressure")[0]).toBe("Of 3 economies checked against eight rules of thumb, 1 cross more lines than a year earlier and 1 cross fewer.");
    expect(text("pressure")[1]).toContain("Cland (4 of 5), Dland (2 of 5) and Eland (1 of 5). These are mechanical checks, not ratings.");
    expect(text("pressure")[2]).toBe("Largest increases over the year: Cland (2 to 4).");
  });

  it("leaves out sections with no figures and does not repeat policy moves", () => {
    expect(sections.map((s) => s.id)).toEqual(["headline", "breadth", "policy", "pressure", "changes"]);
    expect(text("changes")).toEqual(["Coal up 30%. Over three months."]);
    expect(buildBrief({ ...summary, headlines: [], breadth: [], policy: [], changes: [] }, null)).toEqual([]);
  });

  it("exports as text with the method stated", () => {
    const md = briefToMarkdown(sections, "2026-12-07", ["IMF, World Economic Outlook"]);
    expect(md).toContain("# World economy brief, 2026-12-07");
    expect(md).toContain("No language model is involved");
    expect(md).toContain("## Central banks\n\n- Of 2 central banks");
    expect(md.trim().endsWith("Sources: IMF, World Economic Outlook.")).toBe(true);
  });
});

describe("shares of a total", () => {
  const rows = [{ iso3: "A", name: "A", value: 30 }, { iso3: "B", name: "B", value: 50 }];
  it("ranks by value and uses the published total when it covers the rows", () => {
    expect(sharesOf(rows, 200, 5).map((r) => [r.iso3, r.share])).toEqual([["B", 25], ["A", 15]]);
    expect(sharesOf(rows, null, 1).map((r) => [r.iso3, r.share])).toEqual([["B", 62.5]]);
    expect(sharesOf(rows, 10, 5)[0].share).toBe(62.5);
  });
});
