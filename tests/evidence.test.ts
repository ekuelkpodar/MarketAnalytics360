import { describe, expect, it } from "vitest";
import { buildEvidence, EVIDENCE_RULES, renderEvidence, unknownCitations } from "../lib/evidence";
import { IndustryLinkages } from "../lib/linkages";
import { DatasetInfo, IndustryObserved } from "../lib/observedTypes";
import { CompareResult, indicatorById, WorldPulse } from "../lib/world";

const ds = (id: string, attribution: string, name: string): DatasetInfo => ({
  id, name, publisher: attribution, attribution, sourceUrl: "", methodologyUrl: null, refreshCadence: "", redistribution: "allowed", lastSuccess: "2026-12-01T00:00:00Z", isStale: false, staleAfterDays: 100
});

const observed: IndustryObserved = {
  status: "ok", naicsVersion: 2022, mappingNote: null, dataset: ds("bls-qcew", "U.S. Bureau of Labor Statistics", "QCEW"), annualDataset: null, valueAddedDataset: null,
  naics: [{
    code: "3361", title: "Motor Vehicle Manufacturing", fit: "partial", ownership: "Private", annual: null, valueAdded: null,
    series: [{ measure: "employment", unit: "jobs", frequency: "monthly", seasonalAdjustment: "not seasonally adjusted", latestVintage: "2026-12-01",
      points: [{ period: "2025-06-01", value: 200000, revisions: 0 }, { period: "2026-06-01", value: 210000, revisions: 0 }] }]
  }]
};

const linkages: IndustryLinkages = {
  status: "ok", year: 2017, dataset: ds("bea-io-use", "U.S. Bureau of Economic Analysis", "Use table"),
  blocks: [
    { naicsCode: "3361", naicsTitle: "Motor Vehicle Manufacturing", fit: "partial", match: "sum", beaIndustries: [{ code: "336111", title: "Automobile manufacturing" }],
      output: 1000, intermediate: 740, valueAdded: 260, compensation: 100, productUse: 2000,
      suppliers: [{ code: "a", title: "Metal stamping", value: 120, share: 16.2 }], customers: [{ code: "F01000", title: "Personal consumption", kind: "final", value: 800, share: 40 }] },
    { naicsCode: "9999", naicsTitle: "Unmatched", fit: "proxy", match: "none", beaIndustries: [], output: null, intermediate: null, valueAdded: null, compensation: null, productUse: null, suppliers: [], customers: [] }
  ]
};

const macro: CompareResult = {
  status: "ok", indicator: indicatorById("weo_gdp_growth")!, dataset: ds("imf-weo", "International Monetary Fund", "World Economic Outlook"), asOf: null,
  series: [{ country: { iso3: "USA", name: "United States", region: null, incomeGroup: null, isAggregate: false }, unit: "%", frequency: "annual",
    points: [{ period: "2025-01-01", value: 2.3, revisions: 0 }, { period: "2026-01-01", value: 2.1, revisions: 0, forecast: true }] }]
};

const pulse: WorldPulse = {
  status: "ok", changes: [], datasets: [], commodityDataset: ds("wb-commodities", "World Bank", "Pink Sheet"),
  commodities: [{ key: "copper", name: "Copper, world price", unit: "USD per mt", latest: { period: "2026-11-01", value: 13109, revisions: 0 }, monthChange: -9.6, yearChange: -0.04, recent: [] }]
};

describe("buildEvidence", () => {
  const evidence = buildEvidence({ observed, linkages, macro: [macro], pulse });
  const text = renderEvidence(evidence);

  it("numbers every fact and names its source and kind", () => {
    expect(evidence.map((e) => e.id)).toEqual(evidence.map((_, i) => `S${i + 1}`));
    expect(evidence.every((e) => e.source.length > 0)).toBe(true);
    expect(text).toContain("[S1] (observed) U.S. NAICS 3361 Motor Vehicle Manufacturing (partial match to the profile): employment (private sector) was 210,000 in Jun 2026.");
    expect(text).toContain("(derived) U.S. NAICS 3361 Motor Vehicle Manufacturing (partial match to the profile): employment changed +5.0% from a year earlier");
  });
  it("keeps projections apart from estimates and says which is which", () => {
    expect(evidence.find((e) => e.kind === "forecast")?.text).toBe("United States: GDP growth is projected at 2.1% in 2026.");
    expect(evidence.find((e) => e.kind === "estimated")?.text).toBe("United States: GDP growth was 2.3% in 2025.");
  });
  it("describes linkages only where a BEA industry matches", () => {
    expect(text).toContain("output was $1B in 2017, of which 74% was spent on inputs");
    expect(text).toContain("Metal stamping (16.2%)");
    expect(text).not.toContain("9999");
  });
  it("does not print a signed zero", () => {
    expect(text).toContain("Copper: world price was 13,109 USD per mt in Nov 2026, 0.0% from a year earlier.");
  });
  it("gives nothing when nothing is on file", () => {
    const none = buildEvidence({ observed: { ...observed, status: "not_connected", naics: [] }, linkages: null, macro: [], pulse: null });
    expect(none).toEqual([]);
  });
  it("flags citations of sources that were never supplied", () => {
    expect(unknownCitations("Employment rose [S1], and sales tripled [S99] [S99].", evidence)).toEqual(["S99"]);
    expect(unknownCitations("No citations here.", evidence)).toEqual([]);
  });
  it("tells the model to cite and not to compute", () => {
    expect(EVIDENCE_RULES).toContain("no other figures");
    expect(EVIDENCE_RULES).toContain("[S3]");
    expect(EVIDENCE_RULES.toLowerCase()).toContain("do not calculate new figures");
  });
});
