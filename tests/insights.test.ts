import { describe, expect, it } from "vitest";
import { analogues, compareProjections, MIN_TESTED, nowcast, pressureChecks } from "../lib/insights";
import { breadth, CountrySeriesLite, cyclePoints, medianLatest, MIN_BREADTH, policyTracker, QUADRANTS, regionRows } from "../lib/overview";
import { CountrySeries, indicatorById, WorldPoint } from "../lib/world";

const pt = (period: string, value: number, forecast = false): WorldPoint => ({ period, value, revisions: 0, ...(forecast ? { forecast: true } : {}) });
const annual = (values: number[], start: number): WorldPoint[] => values.map((v, i) => pt(`${start + i}-01-01`, v));
const lite = (iso3: string, points: WorldPoint[], region = "Europe"): CountrySeriesLite => ({ iso3, name: iso3, region, points });
const series = (id: string, points: WorldPoint[]): CountrySeries => {
  const indicator = indicatorById(id);
  if (!indicator) throw new Error(`no indicator ${id}`);
  return { indicator, frequency: "annual", points } as unknown as CountrySeries;
};

describe("breadth", () => {
  const rising = Array.from({ length: 12 }, (_, i) => lite(`A${i}`, [pt("2025-10-01", 2), pt("2026-10-01", i < 9 ? 3 : 1), pt("2026-11-01", 5)]));

  it("gives the share of economies that pass, among those with both values", () => {
    const out = breadth(rising, 12, (now, then) => now > then, "2026-01-01");
    expect(out).toEqual([{ period: "2026-10-01", value: 75, count: 12 }]); // November has no value a year earlier
  });

  it("leaves out periods with too few economies", () => {
    expect(breadth(rising.slice(0, MIN_BREADTH - 1), 12, (now, then) => now > then, "2026-01-01")).toEqual([]);
  });

  it("drops the newest period while most economies have yet to report it", () => {
    const months = ["2026-08-01", "2026-09-01", "2026-10-01"];
    const reporting = (latest: number) => rising.map((s, i) => ({ ...s, points: [...months.map((m) => pt(m, 1)), ...(i < latest ? [pt("2026-11-01", 1)] : [])] }));
    expect(breadth(reporting(10), 0, (now) => now > 0, "2026-01-01").map((o) => o.count)).toEqual([12, 12, 12, 10]);
    expect(breadth(reporting(7), 0, (now) => now > 0, "2026-01-01").map((o) => o.period)).toEqual(months);
  });

  it("ignores projections", () => {
    const projected = rising.map((s) => ({ ...s, points: [pt("2026-10-01", 1, true)] }));
    expect(breadth(projected, 0, () => true, "2026-01-01")).toEqual([]);
  });
});

describe("medians and regions", () => {
  it("takes the middle of the latest values and skips economies that stopped reporting", () => {
    const list = [
      lite("A", [pt("2025-11-01", 1), pt("2026-11-01", 2)]),
      lite("B", [pt("2025-11-01", 3), pt("2026-11-01", 4)]),
      lite("C", [pt("2025-10-01", 5), pt("2026-10-01", 9)]),
      lite("OLD", [pt("2024-01-01", 99)])
    ];
    expect(medianLatest(list)).toEqual({ period: "2026-11-01", value: 4, before: 3, count: 3 });
    expect(medianLatest([])).toBeNull();
  });

  it("summarises each region by its middle economy and shows a policy rate only with three central banks", () => {
    const growth = [lite("A", annual([3, 2], 2025)), lite("B", annual([1, 2], 2025)), lite("C", annual([4, 1], 2025)), lite("X", annual([5, 6], 2025), "Asia")];
    const rows = regionRows({ growth, inflation: [], unemployment: [], policy: [lite("A", [pt("2026-11-01", 4)]), lite("B", [pt("2026-11-01", 2)])], year: 2026 });
    const europe = rows.find((r) => r.region === "Europe")!;
    expect(europe.economies).toBe(3);
    expect(europe.growth).toBe(2);
    expect(europe.growthBefore).toBe(3);
    expect(europe.slowing).toBeCloseTo(66.67, 1);
    expect(europe.inflation).toBeNull();
    expect(europe.policyRate).toBeNull();
    expect(rows.find((r) => r.region === "Asia")!.slowing).toBe(0);
  });
});

describe("central-bank tracker", () => {
  const months = (values: number[]): WorldPoint[] => values.map((v, i) => pt(`${2025 + Math.floor((i + 10) / 12)}-${String(((i + 10) % 12) + 1).padStart(2, "0")}-01`, v));

  it("reports the latest move, the count of moves and the change over twelve months", () => {
    // Nov 2025 to Nov 2026: two cuts, then a rise in October 2026.
    const rows = policyTracker([lite("A", months([5, 5, 4.75, 4.75, 4.5, 4.5, 4.5, 4.5, 4.5, 4.5, 4.5, 4.75, 4.75]))]);
    expect(rows).toEqual([{
      iso3: "A", name: "A", rate: 4.75, period: "2026-11-01", lastMove: { period: "2026-10-01", change: 0.25 }, rises: 1, cuts: 2, yearChange: -0.25, stance: "raising"
    }]);
  });

  it("calls a bank on hold when its last move is more than six months old, and drops banks that stopped reporting", () => {
    const rows = policyTracker([
      lite("HOLD", months([3, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5])),
      lite("FLAT", months([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1])),
      lite("GONE", [pt("2024-01-01", 9), pt("2024-02-01", 8)])
    ]);
    expect(rows.map((r) => [r.iso3, r.stance, r.cuts])).toEqual([["HOLD", "on hold", 1], ["FLAT", "on hold", 0]]);
    expect(rows[1].lastMove).toBeNull();
  });
});

describe("cycle map", () => {
  it("places an economy against its own ten-year average and needs seven years of history", () => {
    const growth = [lite("A", annual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 4], 2016)), lite("SHORT", annual([1, 1, 1, 5], 2023))];
    const inflation = [lite("A", annual([3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2], 2016)), lite("SHORT", annual([1, 1, 1, 5], 2023))];
    const points = cyclePoints(growth, inflation, 2026);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ iso3: "A", growth: 4, growthGap: 2, inflation: 2, inflationGap: -1 });
    expect(QUADRANTS.filter((q) => q.test(points[0])).map((q) => q.id)).toEqual(["goldilocks"]);
  });

  it("puts every point in exactly one quadrant", () => {
    for (const [g, i] of [[0, 0], [1, -1], [-1, 1], [-1, -1], [0, -0.1]]) {
      const p = { iso3: "A", name: "A", region: null, growth: 0, inflation: 0, growthGap: g, inflationGap: i };
      expect(QUADRANTS.filter((q) => q.test(p))).toHaveLength(1);
    }
  });
});

describe("pressure points", () => {
  const list = [
    series("reserves_months", [pt("2025-01-01", 2.1)]),
    series("current_account_gdp", [pt("2025-01-01", -6.2)]),
    series("cpi_inflation", [pt("2026-10-01", 4)]),
    series("weo_gov_debt_gdp", [pt("2025-01-01", 95), pt("2026-01-01", 40, true)])
  ];

  it("applies each rule to the latest published figure and leaves missing ones unchecked", () => {
    const by = new Map(pressureChecks(list, "Lower middle income", 2026).map((c) => [c.id, c]));
    expect(by.get("reserves")!.triggered).toBe(true);
    expect(by.get("current_account")!.triggered).toBe(true);
    expect(by.get("inflation")!.triggered).toBe(false);
    expect(by.get("public_debt")).toMatchObject({ triggered: true, value: 95 }); // the projection is not used
    expect(by.get("fiscal")).toMatchObject({ triggered: null, value: null });
    expect(by.get("credit_boom")!.triggered).toBeNull();
  });

  it("shows but does not judge a figure more than three years old", () => {
    const check = pressureChecks(list, "Lower middle income", 2030).find((c) => c.id === "reserves")!;
    expect(check).toMatchObject({ triggered: null, value: 2.1 });
    expect(check.skipped).toMatch(/three years old/);
  });

  it("falls back to annual inflation where no monthly figure is on file", () => {
    const annual = [series("inflation", [pt("2025-01-01", 14)])];
    expect(pressureChecks(annual, null, 2026).find((c) => c.id === "inflation")).toMatchObject({ triggered: true, indicator: "inflation", value: 14 });
    // A current monthly figure wins over the annual one.
    const both = [...annual, series("cpi_inflation", [pt("2026-10-01", 4)])];
    expect(pressureChecks(both, null, 2026).find((c) => c.id === "inflation")).toMatchObject({ triggered: false, indicator: "cpi_inflation" });
  });

  it("does not apply the reserves rules to high-income economies", () => {
    const check = pressureChecks(list, "High income", 2026).find((c) => c.id === "reserves")!;
    expect(check.triggered).toBeNull();
    expect(check.skipped).toMatch(/high-income/);
  });
});

describe("similar past years", () => {
  it("finds the closest earlier years and reports what followed", () => {
    const growth = annual([2, 5, 1, 3, 0, 4, 2.1, 6, -1, 3, 1, 5, 2], 2013);
    const inflation = annual([2, 8, 1, 4, 0, 6, 2.2, 9, 1, 3, 5, 7, 2], 2013);
    const out = analogues(growth, inflation)!;
    expect(out.year).toBe(2025);
    expect(out.matches.map((m) => m.year)).toEqual([2013, 2019, 2015]);
    expect(out.matches[0]).toMatchObject({ nextGrowth: 5, nextInflation: 8 });
    expect(out.matches.every((m) => m.year < 2024)).toBe(true);
  });

  it("needs twelve years on file", () => {
    expect(analogues(annual([1, 2, 3], 2020), annual([1, 2, 3], 2020))).toBeNull();
  });
});

describe("two forecasters", () => {
  it("lines up the first two projected years and skips measures the OECD does not cover", () => {
    const rows = compareProjections([
      series("weo_gdp_growth", [pt("2025-01-01", 2), pt("2026-01-01", 1.5, true), pt("2027-01-01", 1.8, true), pt("2028-01-01", 2, true)]),
      series("oecd_gdp_growth", [pt("2026-01-01", 1.2, true), pt("2027-01-01", 1.6, true)]),
      series("weo_inflation", [pt("2026-01-01", 3, true)])
    ]);
    expect(rows).toEqual([
      { measure: "growth", label: "GDP growth", year: 2026, imf: 1.5, oecd: 1.2 },
      { measure: "growth", label: "GDP growth", year: 2027, imf: 1.8, oecd: 1.6 }
    ]);
  });
});

describe("growth estimate for the quarter in progress", () => {
  // Deterministic pseudo-random numbers so the test does not depend on a seed elsewhere.
  let state = 7;
  const rand = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  const build = (link: number, noise: number) => {
    const production: WorldPoint[] = [];
    const gdp: WorldPoint[] = [];
    let level = 100;
    let previous = 100;
    for (let q = 0; q < 60; q++) {
      const year = 2005 + Math.floor(q / 4) + (2005 + Math.floor(q / 4) >= 2020 ? 2 : 0); // skip the excluded years
      const month = (q % 4) * 3 + 1;
      level *= 1 + rand() * 0.04;
      for (let m = 0; m < 3; m++) production.push(pt(`${year}-${String(month + m).padStart(2, "0")}-01`, level));
      if (q > 0) gdp.push(pt(`${year}-${String(month).padStart(2, "0")}-01`, link * (level / previous - 1) * 100 + rand() * noise));
      previous = level;
    }
    return { gdp, production };
  };

  it("shows an estimate when the method has beaten both simple guesses", () => {
    const { gdp, production } = build(0.5, 0.05);
    const out = nowcast(gdp.slice(0, -1), production);
    expect(out.status).toBe("estimate");
    expect(out.quarter).toBe(gdp[gdp.length - 1].period);
    expect(out.months).toBe(3);
    expect(out.track!.tested).toBeGreaterThanOrEqual(MIN_TESTED);
    expect(out.track!.error).toBeLessThan(Math.min(out.track!.errorNoChange, out.track!.errorAverage));
    expect(out.estimate!).toBeCloseTo(gdp[gdp.length - 1].value, 0);
  });

  it("withholds the estimate when production tells it nothing, and still reports the record", () => {
    const { gdp, production } = build(0, 1);
    const out = nowcast(gdp.slice(0, -1), production);
    expect(out.status).toBe("not_better");
    expect(out.estimate).toBeNull();
    expect(out.track).not.toBeNull();
  });

  it("says so when there is no quarter to estimate or too little history", () => {
    const { gdp, production } = build(0.5, 0.05);
    expect(nowcast(gdp, production).status).toBe("no_new_data");
    expect(nowcast(gdp.slice(0, 10), production.slice(0, 33)).status).toBe("too_short");
  });
});
