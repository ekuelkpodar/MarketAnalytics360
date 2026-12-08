import { describe, expect, it } from "vitest";
import { concentrationOf, concentrationRows, MatrixRow, spillover } from "../lib/links";
import { MIN_CHECKS, riskRow, riskToCsv, sortRisk, yearEarlier } from "../lib/risk";
import { CountrySeries, indicatorById, WorldPoint } from "../lib/world";

const pt = (period: string, value: number, forecast = false): WorldPoint => ({ period, value, revisions: 0, ...(forecast ? { forecast: true } : {}) });
const series = (id: string, points: WorldPoint[], frequency = "annual"): CountrySeries => ({ indicator: indicatorById(id)!, unit: "", frequency, points }) as CountrySeries;
const row = (reporter: string, partner: string, value: number, flow: "export" | "import" = "export"): MatrixRow => ({ reporter, partner, flow, value, year: 2023 });

describe("partner concentration", () => {
  it("gives the largest partner, the largest three and the index against the declared total", () => {
    const c = concentrationOf([{ iso3: "A", value: 50 }, { iso3: "B", value: 30 }, { iso3: "C", value: 10 }, { iso3: "D", value: 10 }], 100);
    expect(c.top).toEqual({ iso3: "A", share: 50 });
    expect(c.topThree).toBe(90);
    expect(c.hhi).toBeCloseTo(0.36, 5);
    expect(c.partners).toBe(4);
  });

  it("uses the sum of partners when the declared total is missing or too small", () => {
    expect(concentrationOf([{ iso3: "A", value: 60 }, { iso3: "B", value: 40 }], null).top!.share).toBe(60);
    expect(concentrationOf([{ iso3: "A", value: 60 }, { iso3: "B", value: 40 }], 50).top!.share).toBe(60);
    expect(concentrationOf([], 100)).toEqual({ partners: 0, top: null, topThree: null, hhi: null });
  });

  it("ranks reporters for one flow, most concentrated first, and ignores the other flow", () => {
    const meta = new Map([["X", { name: "Xland", region: "R" }], ["Y", { name: "Yland", region: "R" }], ["A", { name: "Aland", region: null }], ["B", { name: "Bland", region: null }]]);
    const matrix = [row("X", "WLD", 100), row("X", "A", 90), row("X", "B", 10), row("Y", "WLD", 100), row("Y", "A", 50), row("Y", "B", 50), row("Y", "A", 999, "import")];
    const out = concentrationRows(matrix, "export", meta);
    expect(out.map((r) => [r.iso3, r.topName, Math.round(r.top!.share)])).toEqual([["X", "Aland", 90], ["Y", "Aland", 50]]);
  });
});

describe("a market buying less, one step further", () => {
  // B sells 100 to the market M, a fifth of its GDP of 500. C sells nothing to M but 200 to B.
  const matrix = [row("B", "M", 100), row("B", "WLD", 300), row("C", "B", 200), row("C", "M", 0), row("M", "C", 50)];
  const gdp = new Map([["B", 500], ["C", 1000]]);
  const names = new Map([["B", "Bland"], ["C", "Cland"]]);

  it("passes a first-round loss on to the loser's own suppliers", () => {
    const out = spillover(matrix, "M", 10, gdp, names);
    const b = out.find((r) => r.iso3 === "B")!;
    const c = out.find((r) => r.iso3 === "C")!;
    expect(b).toMatchObject({ firstUsd: 10, firstPctGdp: 2, secondUsd: 0 });
    // B lost 2% of GDP, so it buys 2% less from C: 4 of 200.
    expect(c.firstUsd).toBe(0);
    expect(c.secondUsd).toBeCloseTo(4, 10);
    expect(c.secondPctGdp).toBeCloseTo(0.4, 10);
  });

  it("leaves the market itself out and passes nothing on without GDP on file", () => {
    const out = spillover(matrix, "M", 10, new Map(), names);
    expect(out.find((r) => r.iso3 === "M")).toBeUndefined();
    expect(out.every((r) => r.secondUsd === 0 && r.firstPctGdp === null)).toBe(true);
  });
});

describe("pressure points across countries", () => {
  const country = { iso3: "AAA", name: "Aland", region: "R", incomeGroup: "Lower middle income", isAggregate: false };
  const list = [
    series("reserves_months", [pt("2024-01-01", 4), pt("2025-01-01", 2)]),
    series("current_account_gdp", [pt("2024-01-01", -2), pt("2025-01-01", -7)]),
    series("weo_gov_debt_gdp", [pt("2024-01-01", 95), pt("2025-01-01", 96), pt("2026-01-01", 97, true)]),
    series("cpi_inflation", [pt("2025-10-01", 4), pt("2026-10-01", 5)], "monthly")
  ];

  it("counts lines crossed now and with each series' final twelve months removed", () => {
    const r = riskRow(country, list, 2026)!;
    expect([r.crossed, r.made, r.crossedBefore]).toEqual([3, 4, 1]);
    expect(yearEarlier(list)[0].points).toEqual([pt("2024-01-01", 4)]);
    expect(yearEarlier(list)[2].points.some((p) => p.forecast)).toBe(false);
  });

  it("lists an economy only when enough checks could be made", () => {
    expect(riskRow(country, list.slice(0, MIN_CHECKS - 1), 2026)).toBeNull();
  });

  it("sorts by lines crossed and writes one CSV row per economy", () => {
    const a = riskRow(country, list, 2026)!;
    const b = { ...riskRow({ ...country, iso3: "BBB", name: "Bland, Rep." }, list, 2026)!, crossed: 1 };
    const sorted = sortRisk([b, a]);
    expect(sorted.map((r) => r.iso3)).toEqual(["AAA", "BBB"]);
    const csv = riskToCsv({ status: "ok", columns: [{ id: "reserves", label: "", rule: "" }, { id: "fiscal", label: "", rule: "" }], rows: sorted, datasets: [] }).trim().split("\n");
    expect(csv[0]).toBe("iso3,economy,region,income_group,lines_crossed,checks_made,lines_crossed_a_year_earlier,reserves_value,reserves_period,reserves_result,fiscal_value,fiscal_period,fiscal_result");
    expect(csv[1]).toBe("AAA,Aland,R,Lower middle income,3,4,1,2,2025-01-01,crossed,,,not checked");
    expect(csv[2]).toContain('"Bland, Rep."');
  });
});
