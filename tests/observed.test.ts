import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { getIndustriesList } from "../lib/dataLoader";
import { displayUnit, formatPeriod, formatValue, noiseText, yearOverYear } from "../lib/observedFormat";
import { getIndustryObserved } from "../lib/server/industrySeries";
import { Queryable } from "../lib/server/db";
import { GET } from "../app/api/industries/[id]/observed/route";

const mapping = JSON.parse(fs.readFileSync("data/taxonomy/industry_naics.json", "utf8")) as {
  industryId: string;
  codes: { code: string; fit: string }[];
  note?: string;
}[];
const naics = new Set(
  fs
    .readFileSync("data/taxonomy/naics_2022.csv", "utf8")
    .split("\n")
    .slice(1)
    .map((l) => l.split(",")[0])
    .filter(Boolean)
);

describe("industry to NAICS mapping", () => {
  it("covers every industry exactly once", () => {
    expect(mapping.map((m) => m.industryId).sort()).toEqual(getIndustriesList().map((i) => i.id).sort());
  });

  it("uses only official NAICS 2022 codes and known fit levels", () => {
    expect(naics.size).toBe(2125);
    mapping.forEach((m) =>
      m.codes.forEach((c) => {
        expect(naics.has(c.code), `${m.industryId}: ${c.code}`).toBe(true);
        expect(["exact", "partial", "proxy"]).toContain(c.fit);
      })
    );
  });

  it("explains every industry that has no NAICS equivalent", () => {
    const unmapped = mapping.filter((m) => m.codes.length === 0);
    expect(unmapped.length).toBeGreaterThan(0);
    unmapped.forEach((m) => expect(m.note, m.industryId).toBeTruthy());
  });
});

describe("observed formatting", () => {
  it("formats values and periods", () => {
    expect(formatValue("employment", 292487)).toBe("292,487");
    expect(formatValue("avg_weekly_wage", 2093)).toBe("$2,093");
    expect(formatPeriod("2026-06-01", "monthly")).toBe("Jun 2026");
    expect(formatPeriod("2026-04-01", "quarterly")).toBe("Q2 2026");
    expect(formatPeriod("2023-01-01", "annual")).toBe("2023");
  });

  it("shows Census payroll in dollars and explains noise flags", () => {
    // Census publishes payroll in thousands of dollars.
    expect(formatValue("annual_payroll", 12_240_000)).toBe("$12.24B");
    expect(displayUnit({ measure: "annual_payroll", unit: "thousand USD" })).toBe("USD, abbreviated");
    expect(displayUnit({ measure: "establishments", unit: "establishments" })).toBe("establishments");
    expect(noiseText("H")).toContain("2% to under 5%");
    expect(noiseText(null)).toBeNull();
    expect(noiseText("?")).toBeNull();
  });

  it("shows BEA value added in dollars", () => {
    // BEA publishes value added in billions of dollars.
    expect(formatValue("value_added", 168)).toBe("$168B");
    expect(formatValue("value_added", 27720.7)).toBe("$27.72T");
    expect(displayUnit({ measure: "value_added", unit: "Billions of dollars" })).toBe("current USD, abbreviated");
  });

  it("computes year-over-year change only when the prior year is on file", () => {
    const p = (period: string, value: number) => ({ period, value, revisions: 0 });
    expect(yearOverYear([p("2025-06-01", 200), p("2026-06-01", 210)])).toBeCloseTo(5);
    expect(yearOverYear([p("2025-07-01", 200), p("2026-06-01", 210)])).toBeNull();
    expect(yearOverYear([p("2025-06-01", 0), p("2026-06-01", 210)])).toBeNull();
    expect(yearOverYear([])).toBeNull();
  });
});

// A stand-in database that answers by which table the query reads.
function fakeDb(parts: { mapping?: any[]; note?: any[]; dataset?: any[]; series?: any[]; links?: any[]; annual?: any[]; bea?: any[] }): Queryable {
  return {
    query: async (text: string, params?: unknown[]) => {
      if (text.includes("from bea_naics")) return { rows: parts.bea ?? [] };
      if (text.includes("from series_naics_2022")) return { rows: parts.annual ?? [] };
      if (text.includes("from naics_concordance")) return { rows: parts.links ?? [] };
      if (text.includes("from industry_naics")) return { rows: parts.mapping ?? [] };
      if (text.includes("from industry_mapping_notes")) return { rows: parts.note ?? [] };
      if (text.includes("from datasets")) return { rows: (parts.dataset ?? []).filter((d) => d.id === params?.[0]) };
      return { rows: parts.series ?? [] };
    }
  };
}
const cbpDataset = {
  id: "census-cbp",
  name: "County Business Patterns",
  refresh_cadence: "Annual",
  methodology_url: null,
  stale_after_days: 400,
  publisher: "U.S. Census Bureau",
  attribution: "U.S. Census Bureau",
  url: "https://www.census.gov/",
  redistribution: "allowed",
  last_success: new Date("2026-12-01T00:00:00Z"),
  is_stale: false
};
const annualRow = (code: string, measure: string, values: [number, string | null][]) => ({
  naics_code: code,
  measure,
  unit: "employees",
  frequency: "annual",
  seasonal_adjustment: "not seasonally adjusted",
  latest_vintage: "2026-12-01",
  points: values.map(([v, flag], i) => ({ period: `202${2 + i}-01-01`, value: String(v), revisions: "0", flag }))
});
const row = (ownership: string, measure: string, values: number[]) => ({
  naics_code: "485",
  measure,
  unit: "jobs",
  frequency: "monthly",
  ownership,
  seasonal_adjustment: "not seasonally adjusted",
  latest_vintage: new Date("2026-12-04T00:00:00Z"),
  points: values.map((v, i) => ({ period: `2026-0${i + 1}-01`, value: String(v), revisions: i === 0 ? "1" : "0" }))
});

describe("getIndustryObserved", () => {
  it("reports an unmapped industry with its note", async () => {
    const out = await getIndustryObserved(fakeDb({ note: [{ note: "No NAICS category." }] }), "luxury-goods");
    expect(out).toMatchObject({ status: "unmapped", mappingNote: "No NAICS category.", naics: [] });
  });

  it("reports no_data when the mapped codes have no series", async () => {
    const out = await getIndustryObserved(fakeDb({ mapping: [{ naics_code: "485", fit: "exact", title: "Transit" }] }), "x");
    expect(out.status).toBe("no_data");
    expect(out.naics[0]).toMatchObject({ code: "485", ownership: null, series: [] });
  });

  it("prefers private ownership and converts numeric strings", async () => {
    const out = await getIndustryObserved(
      fakeDb({
        mapping: [{ naics_code: "485", fit: "exact", title: "Transit" }],
        series: [row("Local government", "employment", [900, 910]), row("Private", "employment", [500, 510]), row("Private", "establishments", [7])]
      }),
      "x"
    );
    expect(out.status).toBe("ok");
    expect(out.naics[0].ownership).toBe("Private");
    expect(out.naics[0].series.map((s) => s.measure)).toEqual(["employment", "establishments"]);
    expect(out.naics[0].series[0].points[0]).toEqual({ period: "2026-01-01", value: 500, revisions: 1 });
    expect(out.naics[0].series[0].latestVintage).toBe("2026-12-04");
  });

  it("leaves County Business Patterns out when it is not in the registry", async () => {
    const out = await getIndustryObserved(fakeDb({ mapping: [{ naics_code: "485", fit: "exact", title: "Transit" }] }), "x");
    expect(out.annualDataset).toBeNull();
    expect(out.naics[0].annual).toBeNull();
  });

  it("attaches County Business Patterns series and concordance links to each code", async () => {
    const out = await getIndustryObserved(
      fakeDb({
        mapping: [
          { naics_code: "3361", fit: "partial", title: "Motor Vehicle Manufacturing" },
          { naics_code: "4582", fit: "partial", title: "Shoe Retailers" }
        ],
        dataset: [cbpDataset],
        links: [
          { naics_2022: "3361", to_version: 2017, to_code: "3361", relation: "equivalent", title: "Motor Vehicle Manufacturing" },
          { naics_2022: "4582", to_version: 2017, to_code: "4482", relation: "partial", title: "Shoe Stores" }
        ],
        annual: [
          annualRow("3361", "annual_payroll", [[12000000, "G"]]),
          annualRow("3361", "establishments", [[400, null], [408, null]]),
          annualRow("3361", "employment_mid_march", [[150000, "H"], [153000, "H"]])
        ]
      }),
      "x"
    );
    expect(out.status).toBe("ok"); // Census data alone is enough to have something to show
    expect(out.dataset).toBeNull();
    expect(out.annualDataset).toMatchObject({ id: "census-cbp", isStale: false });
    const [vehicles, shoes] = out.naics;
    expect(vehicles.series).toEqual([]);
    expect(vehicles.annual?.series.map((s) => s.measure)).toEqual(["establishments", "employment_mid_march", "annual_payroll"]);
    expect(vehicles.annual?.series[1].points).toEqual([
      { period: "2022-01-01", value: 150000, revisions: 0, flag: "H" },
      { period: "2023-01-01", value: 153000, revisions: 0, flag: "H" }
    ]);
    expect(vehicles.annual?.series[0].points[0]).toEqual({ period: "2022-01-01", value: 400, revisions: 0 });
    expect(vehicles.annual?.links).toEqual([{ version: 2017, code: "3361", title: "Motor Vehicle Manufacturing", relation: "equivalent" }]);
    // A reorganised category keeps its link, so the UI can explain it, but gets no values.
    expect(shoes.annual).toEqual({ links: [{ version: 2017, code: "4482", title: "Shoe Stores", relation: "partial" }], series: [] });
  });

  describe("BEA value added", () => {
    const beaDataset = { ...cbpDataset, id: "bea-gdp-by-industry", name: "GDP by industry: value added", attribution: "U.S. Bureau of Economic Analysis" };
    const link = (naics: string, code: string, level: string, relation: string, values?: number[]) => ({
      naics_code: naics,
      bea_code: code,
      bea_title: `BEA ${code}`,
      bea_level: level,
      relation,
      ...(values
        ? {
            measure: "value_added",
            unit: "Billions of dollars",
            frequency: "annual",
            seasonal_adjustment: "not seasonally adjusted",
            latest_vintage: "2026-12-01",
            points: values.map((v, i) => ({ period: `202${2 + i}-01-01`, value: String(v), revisions: "0" }))
          }
        : { measure: null, unit: null, frequency: null, seasonal_adjustment: null, latest_vintage: null, points: null })
    });
    const run = (bea: any[], codes = ["3361"]) =>
      getIndustryObserved(fakeDb({ mapping: codes.map((c) => ({ naics_code: c, fit: "partial", title: c })), dataset: [beaDataset], bea }), "x");

    it("is left out when BEA is not in the registry", async () => {
      const out = await getIndustryObserved(fakeDb({ mapping: [{ naics_code: "3361", fit: "partial", title: "x" }] }), "x");
      expect(out.valueAddedDataset).toBeNull();
      expect(out.naics[0].valueAdded).toBeNull();
    });

    it("uses the equivalent industry when it has values", async () => {
      const out = await run([link("3361", "33DG", "sector", "broader", [900]), link("3361", "3361", "underlying_summary", "equivalent", [50, 52])]);
      expect(out.status).toBe("ok");
      expect(out.naics[0].valueAdded?.industry).toEqual({ code: "3361", title: "BEA 3361", level: "underlying_summary", relation: "equivalent" });
      expect(out.naics[0].valueAdded?.series?.points.map((p) => p.value)).toEqual([50, 52]);
      expect(out.naics[0].valueAdded?.series?.measure).toBe("value_added");
    });

    it("falls back to the narrowest broader industry that has values", async () => {
      const out = await run([
        link("3361", "33DG", "sector", "broader", [900]),
        link("3361", "3361MV", "summary", "broader", [160, 168]),
        link("3361", "3361", "underlying_summary", "equivalent") // equivalent, but BEA publishes no values at this level
      ]);
      expect(out.naics[0].valueAdded?.industry).toMatchObject({ code: "3361MV", relation: "broader" });
      expect(out.naics[0].valueAdded?.series?.points.at(-1)?.value).toBe(168);
    });

    it("names the matching industry when no values are on file, and reports no match otherwise", async () => {
      const out = await run([link("3361", "33DG", "sector", "broader"), link("3361", "3361MV", "summary", "broader")], ["3361", "48-49"]);
      expect(out.status).toBe("no_data");
      expect(out.naics[0].valueAdded).toEqual({ industry: { code: "3361MV", title: "BEA 3361MV", level: "summary", relation: "broader" }, series: null });
      expect(out.naics[1].valueAdded).toEqual({ industry: null, series: null });
    });
  });

  it("falls back to the largest ownership when there is no private series", async () => {
    const out = await getIndustryObserved(
      fakeDb({
        mapping: [{ naics_code: "485", fit: "exact", title: "Transit" }],
        series: [row("State government", "employment", [100]), row("Local government", "employment", [900])]
      }),
      "x"
    );
    expect(out.naics[0].ownership).toBe("Local government");
  });
});

describe("/api/industries/[id]/observed", () => {
  it("returns 404 for an unknown industry and not_connected without a database", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const req = new Request("http://localhost/x");
    expect((await GET(req, { params: Promise.resolve({ id: "nope" }) })).status).toBe(404);
    const res = await GET(req, { params: Promise.resolve({ id: "automotive" }) });
    expect(await res.json()).toMatchObject({ status: "not_connected", naics: [] });
    vi.unstubAllEnvs();
  });
});
