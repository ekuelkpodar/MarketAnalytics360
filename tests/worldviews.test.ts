import { describe, expect, it } from "vitest";
import { buildWorldEvidence } from "../lib/evidence";
import { comparableDivision } from "../lib/international";
import { fuelShock, marketShock, propagateCost } from "../lib/scenarios";
import {
  conditionOf, correlation, CountryDetail, CountrySeries, CountryValue, indicatorById, INDICATORS, median, pairCountries, plainUnit, ratioTicks, scoreAgainst, standardGroups,
  subtractSeries, unusualMove, WorldPoint
} from "../lib/world";
import { alertFires } from "../components/world/Watchlist";

const pt = (period: string, value: number, forecast = false): WorldPoint => ({ period, value, revisions: 0, ...(forecast ? { forecast: true } : {}) });
const monthly = (values: number[], startYear = 2020): WorldPoint[] =>
  values.map((v, i) => pt(`${startYear + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`, v));

describe("calculated indicators", () => {
  it("subtracts only where both series have a published value", () => {
    const rate = [pt("2026-08-01", 4), pt("2026-09-01", 4), pt("2026-10-01", 3.75), pt("2026-11-01", 3.5, true)];
    const cpi = [pt("2026-09-01", 3.1), pt("2026-10-01", 2.9), pt("2026-11-01", 2.8)];
    expect(subtractSeries(rate, cpi)).toEqual([pt("2026-09-01", 0.9), pt("2026-10-01", 0.85)]);
  });

  it("every calculated indicator names two indicators that exist and is labeled derived", () => {
    const derived = INDICATORS.filter((i) => i.derived);
    expect(derived.length).toBeGreaterThan(0);
    for (const i of derived) {
      expect(i.infoState).toBe("derived");
      expect(i.derived!.minus.every((id) => indicatorById(id) && !indicatorById(id)!.derived)).toBe(true);
    }
  });

  it("median of an even and an odd list, and of nothing", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("current conditions", () => {
  const series = (points: WorldPoint[]): CountrySeries => ({ indicator: indicatorById("cpi_inflation")!, unit: "% per year", frequency: "monthly", points });

  it("compares with a year earlier and the ten-year average", () => {
    const values = Array.from({ length: 84 }, (_, i) => (i < 72 ? 2 : 3));
    const c = conditionOf("prices", "Prices", series(monthly(values)))!;
    expect(c.period).toBe("2026-12-01");
    expect(c.value).toBe(3);
    expect(c.yearAgo).toBe(2);
    expect(c.direction).toBe("up");
    expect(c.average).toBeCloseTo((72 * 2 + 11 * 3) / 83, 6);
  });

  it("leaves out the comparison when history is short, and ignores projections", () => {
    const c = conditionOf("prices", "Prices", series([pt("2026-09-01", 2.5), pt("2026-10-01", 2.9), pt("2026-11-01", 9, true)]))!;
    expect(c).toMatchObject({ period: "2026-10-01", value: 2.9, yearAgo: null, average: null, direction: null });
    expect(conditionOf("prices", "Prices", series([pt("2026-11-01", 9, true)]))).toBeNull();
  });
});

describe("scorecard", () => {
  it("ranks from the highest value and needs at least five peers", () => {
    expect(scoreAgainst(7, [1, 3, 7, 9, 11])).toEqual({ peerMedian: 7, peers: 5, rank: 3 });
    expect(scoreAgainst(11, [1, 3, 7, 9, 11])!.rank).toBe(1);
    expect(scoreAgainst(7, [1, 3, 7, 9])).toBeNull();
  });
});

describe("two indicators together", () => {
  const cv = (iso3: string, value: number): CountryValue => ({
    iso3, name: iso3, region: "R", incomeGroup: "G", isAggregate: false, frequency: "annual", unit: "u", current: pt("2025-01-01", value), previous: null, recent: []
  });

  it("pairs only economies that have both values", () => {
    const points = pairCountries([cv("AAA", 1), cv("BBB", 2)], [cv("BBB", 20), cv("CCC", 30)]);
    expect(points.map((p) => [p.iso3, p.x, p.y])).toEqual([["BBB", 2, 20]]);
  });

  it("correlation needs ten points and some variation", () => {
    const line = Array.from({ length: 12 }, (_, i) => ({ x: i, y: 2 * i + 1 }));
    expect(correlation(line)).toBeCloseTo(1, 9);
    expect(correlation(line.map((p) => ({ x: p.x, y: -p.y })))).toBeCloseTo(-1, 9);
    expect(correlation(line.slice(0, 9))).toBeNull();
    expect(correlation(line.map((p) => ({ x: p.x, y: 5 })))).toBeNull();
  });

  it("builds groups from regions and income groups", () => {
    const groups = standardGroups([
      { iso3: "AAA", name: "A", region: "Europe", incomeGroup: "High income", isAggregate: false },
      { iso3: "BBB", name: "B", region: "Europe", incomeGroup: null, isAggregate: false }
    ]);
    expect(groups).toEqual([
      { id: "income:High income", name: "High income", members: ["AAA"] },
      { id: "region:Europe", name: "Europe", members: ["AAA", "BBB"] }
    ]);
  });
});

describe("unusual moves", () => {
  const steady = Array.from({ length: 60 }, (_, i) => 100 + (i % 2 ? 0.2 : -0.2));

  it("measures the latest change against the series' own history", () => {
    const move = unusualMove(monthly([...steady, 104]), false)!;
    expect(move.change).toBeCloseTo(3.8, 6);
    expect(move.z).toBeGreaterThan(8);
    expect(Math.abs(unusualMove(monthly([...steady, 99.8]), false)!.z)).toBeLessThan(1.5);
  });

  it("says nothing with short history, a flat series, or a zero base in percent terms", () => {
    expect(unusualMove(monthly(steady.slice(0, 20)), false)).toBeNull();
    expect(unusualMove(monthly(Array(60).fill(5)), false)).toBeNull();
    expect(unusualMove(monthly([...Array(59).fill(1), 0, 2]), true)).toBeNull();
  });
});

describe("what-if arithmetic", () => {
  it("fuel prices: exporters gain and importers lose in proportion to net fuel trade", () => {
    const rows = fuelShock([
      { iso3: "IMP", name: "Importer", year: 2023, fuelExports: 10, fuelImports: 110, gdp: 1000 },
      { iso3: "EXP", name: "Exporter", year: 2023, fuelExports: 300, fuelImports: 0, gdp: 1000 },
      { iso3: "UNK", name: "No GDP", year: 2023, fuelExports: 5, fuelImports: 0, gdp: null }
    ], 20);
    expect(rows.map((r) => [r.iso3, r.effectUsd, r.effectPctGdp])).toEqual([["EXP", 60, 6], ["IMP", -20, -2], ["UNK", 1, null]]);
    expect(fuelShock(rows, -50)[0].iso3).toBe("IMP"); // a price fall reverses the order
  });

  it("a market buying less: dependence and loss relative to GDP", () => {
    const [a, b] = marketShock([
      { iso3: "AAA", name: "A", year: 2023, exportsToMarket: 50, totalExports: 200, gdp: 1000 },
      { iso3: "BBB", name: "B", year: 2023, exportsToMarket: 300, totalExports: 400, gdp: 1000 }
    ], 10);
    expect(a).toMatchObject({ iso3: "BBB", shareOfExports: 75, shareOfGdp: 30, lossUsd: 30, lossPctGdp: 3 });
    expect(b).toMatchObject({ iso3: "AAA", shareOfExports: 25, shareOfGdp: 5, lossUsd: 5, lossPctGdp: 0.5 });
  });

  it("input costs travel through suppliers", () => {
    // Refining spends 50 cents on crude per dollar of output; trucking spends 20 cents on refined fuel; retail 10 cents on trucking.
    const shares = new Map([
      ["crude", new Map<string, number>()],
      ["refining", new Map([["crude", 0.5]])],
      ["trucking", new Map([["refining", 0.2]])],
      ["retail", new Map([["trucking", 0.1]])]
    ]);
    const out = propagateCost(shares, "crude", 20);
    expect(out.map((r) => r.code)).toEqual(["refining", "trucking", "retail"]);
    expect(out[0]).toMatchObject({ direct: 10, total: 10 });
    expect(out[1].direct).toBe(0);
    expect(out[1].total).toBeCloseTo(2, 9);
    expect(out[2].total).toBeCloseTo(0.2, 9);
  });

  it("the shocked product keeps the assumed price even when it buys from itself or its users", () => {
    const shares = new Map([
      ["power", new Map([["power", 0.3], ["gas", 0.4]])],
      ["gas", new Map([["power", 0.1]])]
    ]);
    const out = propagateCost(shares, "power", 10);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ code: "gas", direct: 1 });
    expect(out[0].total).toBeCloseTo(1, 9);
  });
});

describe("industry abroad", () => {
  it("uses a division only when the whole profile sits in one", () => {
    expect(comparableDivision([{ code: "21", title: "Pharmaceuticals" }])).toEqual({ code: "21", title: "Pharmaceuticals" });
    expect(comparableDivision([{ code: "29", title: "Motor vehicles" }, { code: "45", title: "Motor trade" }])).toBeNull();
    expect(comparableDivision([])).toBeNull();
  });
});

describe("watchlist alerts", () => {
  const item = { iso3: "USA", name: "United States", indicator: "cpi_inflation", value: 3, period: "2026-10-01", addedOn: "2026-12-01" };
  it("fire only past the level, in the chosen direction", () => {
    expect(alertFires({ ...item, alert: { when: "above", level: 3 } }, 3.1)).toBe(true);
    expect(alertFires({ ...item, alert: { when: "above", level: 3 } }, 3)).toBe(false);
    expect(alertFires({ ...item, alert: { when: "below", level: 3 } }, 2.9)).toBe(true);
    expect(alertFires(item, 99)).toBe(false);
  });
});

describe("facts for a question about countries", () => {
  const dataset = { id: "bis-cpi", name: "Consumer prices", publisher: "BIS", attribution: "Bank for International Settlements", sourceUrl: "", methodologyUrl: null, refreshCadence: "Monthly", redistribution: "allowed" as const, lastSuccess: null, isStale: false, staleAfterDays: 45 };
  const detail: CountryDetail = {
    status: "ok", country: { iso3: "DEU", name: "Germany", region: "Europe", incomeGroup: "High income", isAggregate: false }, asOf: null, cycle: null,
    series: [
      { indicator: indicatorById("cpi_inflation")!, unit: "% per year", frequency: "monthly", points: [pt("2026-10-01", 2.8)] },
      { indicator: indicatorById("weo_gdp_growth")!, unit: "% per year", frequency: "annual", points: [pt("2025-01-01", 0.2), pt("2026-01-01", 1.1, true)] },
      { indicator: indicatorById("life_expectancy")!, unit: "years", frequency: "annual", points: [pt("2024-01-01", 81)] }
    ],
    datasets: [dataset], conditions: [], pressure: [], analogues: null, projections: [], nowcast: null, scorecard: null, industries: [], sectors: [],
    trade: {
      year: 2023, dataset: { ...dataset, id: "wits-trade", attribution: "World Bank WITS", name: "Goods trade" },
      exports: { total: 100, topShare: 10, topThreeShare: null, partners: [{ iso3: "USA", name: "United States", value: 10, share: 10 }], products: [{ code: "84-85_MachElec", name: "Mach and Elec", value: 27, share: 27 }] },
      imports: { total: null, topShare: null, topThreeShare: null, partners: [{ iso3: "CHN", name: "China", value: 9, share: null }], products: [] }
    }
  };

  it("lists published values, labels projections, and adds nothing that is not on file", () => {
    const facts = buildWorldEvidence([detail, { ...detail, status: "no_data", country: null }]);
    expect(facts.map((f) => [f.id, f.kind])).toEqual([["S1", "estimated"], ["S2", "forecast"], ["S3", "observed"], ["S4", "derived"], ["S5", "derived"]]);
    expect(facts[1].text).toBe("Germany: GDP growth is projected at 1.1% in 2026.");
    expect(facts[2].text).toContain("was 2.8% (% per year) in Oct 2026.");
    expect(facts[2].source).toBe("Bank for International Settlements, Consumer prices");
    expect(facts[3].text).toContain("United States (10.0%)");
    expect(facts.some((f) => f.text.includes("China"))).toBe(false); // no share without a total
    expect(facts.some((f) => f.text.includes("81"))).toBe(false); // not one of the facts sent
  });
});

describe("units and ticks", () => {
  it("writes scaled units out in full", () => {
    expect(plainUnit(59.5, "thousand persons")).toEqual({ value: 59500, unit: "persons" });
    expect(plainUnit(2, "million EUR, current prices")).toEqual({ value: 2e6, unit: "EUR, current prices" });
    expect(plainUnit(3, "% of GDP")).toEqual({ value: 3, unit: "% of GDP" });
  });

  it("picks round ticks for a ratio scale", () => {
    expect(ratioTicks(1300, 60000)).toEqual([2000, 5000, 10000, 20000, 50000]);
    expect(ratioTicks(-1, 10)).toEqual([]);
  });
});
