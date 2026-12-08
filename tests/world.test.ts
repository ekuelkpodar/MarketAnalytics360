import { describe, expect, it } from "vitest";
import {
  binFor, buildScale, cyclePosition, formatIndicator, formatWorldPeriod, INDICATORS, indexSeries, oldestComparable, overviewToCsv, percentChange,
  pickCurrent, shareOf, WorldOverview, WorldPoint
} from "../lib/world";
import { parseAsOf } from "../lib/server/world";

const pts = (start: number, values: number[], forecastFrom?: number): WorldPoint[] =>
  values.map((value, i) => ({ period: `${start + i}-01-01`, value, revisions: 0, ...(forecastFrom && start + i >= forecastFrom ? { forecast: true } : {}) }));

describe("indicator catalog", () => {
  it("has unique ids and says what kind of number each is", () => {
    expect(new Set(INDICATORS.map((i) => i.id)).size).toBe(INDICATORS.length);
    for (const i of INDICATORS) expect(["observed", "estimated", "forecast", "derived"]).toContain(i.infoState);
    expect(INDICATORS.filter((i) => i.dataset === "imf-weo").every((i) => i.infoState === "forecast")).toBe(true);
    expect(INDICATORS.find((i) => i.id === "unemployment")?.infoState).toBe("estimated");
  });
});

describe("formatting", () => {
  it("formats by kind", () => {
    expect(formatIndicator("percent", 2.16)).toBe("2.2%");
    expect(formatIndicator("rate", 3.875)).toBe("3.88%");
    expect(formatIndicator("usd", 5.05e12)).toBe("$5.05T");
    expect(formatIndicator("number", 83_500_000)).toBe("83.5M");
    expect(formatIndicator("number", 0.904)).toBe("0.904");
    expect(formatWorldPeriod("2026-11-01", "monthly")).toBe("Nov 2026");
    expect(formatWorldPeriod("2025-01-01", "annual")).toBe("2025");
  });
  it("gives no percent change without a usable base", () => {
    expect(percentChange(100, 110)).toBeCloseTo(10);
    expect(percentChange(-2, -1)).toBeCloseTo(50);
    expect(percentChange(0, 5)).toBeNull();
    expect(percentChange(undefined, 5)).toBeNull();
  });
});

describe("pickCurrent", () => {
  it("shows the latest published value for observed indicators", () => {
    const picked = pickCurrent(pts(2022, [1, 2, 3]), "observed");
    expect(picked?.current.value).toBe(3);
    expect(picked?.previous?.value).toBe(2);
  });
  it("shows the first projected year for outlook indicators", () => {
    const picked = pickCurrent(pts(2024, [1, 2, 3, 4], 2026), "forecast");
    expect(picked?.current).toMatchObject({ period: "2026-01-01", forecast: true });
    expect(picked?.previous?.period).toBe("2025-01-01");
  });
  it("returns nothing for an empty series", () => {
    expect(pickCurrent([], "observed")).toBeNull();
  });
});

describe("derived views", () => {
  it("shares need a total", () => {
    expect(shareOf(25, 100)).toBe(25);
    expect(shareOf(25, null)).toBeNull();
    expect(shareOf(25, 0)).toBeNull();
  });
  it("indexes to the first period every series has", () => {
    const out = indexSeries([{ id: "a", points: pts(2019, [50, 100, 150]) }, { id: "b", points: pts(2020, [10, 5]) }]);
    expect(out?.base).toBe("2020-01-01");
    expect(out?.series[0].points.map((p) => p.value)).toEqual([100, 150]);
    expect(out?.series[1].points.map((p) => p.value)).toEqual([100, 50]);
    expect(out?.series[0].id).toBe("a");
  });
  it("does not index series with no period in common", () => {
    expect(indexSeries([{ points: pts(2010, [1]) }, { points: pts(2020, [1]) }])).toBeNull();
    expect(indexSeries([])).toBeNull();
  });
  it("limits how old a value may be", () => {
    expect(oldestComparable("2025-01-01", "annual")).toBe("2022-01-01");
    expect(oldestComparable("2026-11-01", "monthly")).toBe("2026-05-01");
  });
});

describe("cyclePosition", () => {
  const history = [2, 2, 2, 2, 2, 2, 2, 2, 2, 2]; // average 2
  it("classifies the four phases and ignores projections", () => {
    expect(cyclePosition(pts(2014, [...history, 2.5, 3, 9, 9], 2026))).toMatchObject({ phase: "expansion", year: 2025, growth: 3, previous: 2.5, averageYears: 10 });
    expect(cyclePosition(pts(2014, [...history, 4, 3]))?.phase).toBe("slowdown");
    expect(cyclePosition(pts(2014, [...history, 1, 0.5]))?.phase).toBe("downturn");
    expect(cyclePosition(pts(2014, [...history, -1, 0.5]))?.phase).toBe("recovery");
  });
  it("is not calculated on a short or broken history", () => {
    expect(cyclePosition(pts(2020, [1, 2, 3, 4, 5, 6]))).toBeNull();
    const gap = pts(2014, [...history, 1, 2]);
    gap[gap.length - 1].period = "2027-01-01";
    expect(cyclePosition(gap)).toBeNull();
  });
});

describe("heatmap scale", () => {
  it("uses one hue when values are positive and spreads countries evenly", () => {
    const scale = buildScale([1, 2, 3, 4, 5, 6, 7, 8, 9, 1000]);
    expect(scale.diverging).toBe(false);
    expect(scale.bins).toHaveLength(5);
    expect(binFor(scale.bins, 1)?.color).toBe(scale.bins[0].color);
    expect(binFor(scale.bins, 1000)?.color).toBe(scale.bins[4].color);
    expect(binFor(scale.bins, 10)?.color).toBe(scale.bins[4].color); // the outlier does not flatten the rest
  });
  it("meets at zero when a meaningful share is negative", () => {
    const scale = buildScale([-5, -1, -0.5, 0.5, 1, 2, 3, 4]);
    expect(scale.diverging).toBe(true);
    const neg = binFor(scale.bins, -0.1)!;
    const pos = binFor(scale.bins, 0.1)!;
    expect(neg.to).toBe(0);
    expect(pos.from).toBe(0);
    expect(neg.color).not.toBe(pos.color);
  });
  it("copes with few distinct values and with none", () => {
    expect(buildScale([]).bins).toEqual([]);
    expect(buildScale([3, 3, 3]).bins).toHaveLength(1);
  });
});

describe("export and input checks", () => {
  it("writes a CSV that names the kind of each value and its source", () => {
    const overview: WorldOverview = {
      status: "ok", indicator: INDICATORS.find((i) => i.id === "weo_gdp_growth")!, asOf: "2026-12-01", outdated: [],
      dataset: { id: "imf-weo", name: "WEO", publisher: "IMF", attribution: "IMF, World Economic Outlook", sourceUrl: "", methodologyUrl: null, refreshCadence: "", redistribution: "review", lastSuccess: null, isStale: false, staleAfterDays: 1 },
      countries: [{ iso3: "DEU", name: 'Germany, "Federal"', region: "Europe & Central Asia", incomeGroup: "High income", isAggregate: false, frequency: "annual", unit: "% per year", current: { period: "2026-01-01", value: 1.3, forecast: true, revisions: 0 }, previous: null, recent: [] }],
      aggregates: []
    };
    const [head, row] = overviewToCsv(overview).trim().split("\n");
    expect(head.split(",")).toContain("as_known_on");
    expect(row).toBe('DEU,"Germany, ""Federal""",Europe & Central Asia,no,"Real GDP growth, IMF estimate and projection",% per year,2026-01-01,1.3,forecast,,,"IMF, World Economic Outlook",2026-12-01');
  });
  it("accepts only real ISO dates as 'as known on'", () => {
    expect(parseAsOf("2026-12-01")).toBe("2026-12-01");
    expect(parseAsOf("2026-13-45")).toBeNull();
    expect(parseAsOf("yesterday; drop table")).toBeNull();
    expect(parseAsOf(null)).toBeNull();
  });
});
