import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { getIndustriesList } from "../lib/dataLoader";
import { formatPeriod, formatValue, yearOverYear } from "../lib/observedFormat";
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
function fakeDb(parts: { mapping?: any[]; note?: any[]; dataset?: any[]; series?: any[] }): Queryable {
  return {
    query: async (text: string) => {
      if (text.includes("from industry_naics")) return { rows: parts.mapping ?? [] };
      if (text.includes("from industry_mapping_notes")) return { rows: parts.note ?? [] };
      if (text.includes("from datasets")) return { rows: parts.dataset ?? [] };
      return { rows: parts.series ?? [] };
    }
  };
}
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
