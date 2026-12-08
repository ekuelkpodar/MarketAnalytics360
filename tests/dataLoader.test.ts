import { describe, expect, it } from "vitest";
import {
  getIndustriesList,
  getIndustryData,
  getPlayersByIndustry,
  getScenarios,
  getTrends,
  getValueChainMap,
  missingSections
} from "../lib/dataLoader";
import { industrySchema, parseDataset } from "../lib/schemas";

describe("dataLoader", () => {
  it("loads every industry with a unique id", () => {
    const list = getIndustriesList();
    expect(list.length).toBeGreaterThan(0);
    expect(new Set(list.map((i) => i.id)).size).toBe(list.length);
  });

  it("returns the full bundle for an industry with detail on file", () => {
    const bundle = getIndustryData("automotive");
    expect(bundle).toBeDefined();
    expect(missingSections(bundle!)).toEqual([]);
    expect(bundle!.demographics!.customerSegments.length).toBeGreaterThan(0);
  });

  it("returns null sections, not placeholders, when no detail is on file", () => {
    const withoutDetail = getIndustriesList().find((i) => missingSections(getIndustryData(i.id)!).length === 4);
    expect(withoutDetail).toBeDefined();
    const bundle = getIndustryData(withoutDetail!.id)!;
    expect(bundle.industry.id).toBe(withoutDetail!.id);
    expect(bundle.demographics).toBeNull();
    expect(bundle.macro).toBeNull();
    expect(bundle.indicators).toBeNull();
    expect(bundle.riskProfile).toBeNull();
  });

  it("returns undefined for an unknown industry instead of another industry's data", () => {
    expect(getIndustryData("does-not-exist")).toBeUndefined();
  });

  it("only attaches detail records to industries that exist", () => {
    const ids = new Set(getIndustriesList().map((i) => i.id));
    // Every industry resolves; the sections it has belong to it.
    ids.forEach((id) => {
      const b = getIndustryData(id)!;
      [b.demographics, b.macro, b.indicators, b.riskProfile].forEach((s) => {
        if (s) expect(s.industryId).toBe(id);
      });
    });
  });

  it("loads the supporting datasets", () => {
    expect(getTrends().length).toBeGreaterThan(0);
    expect(getScenarios().length).toBeGreaterThan(0);
    expect(getValueChainMap("automotive")).toBeDefined();
    expect(getPlayersByIndustry("automotive")).toBeDefined();
    expect(getValueChainMap("does-not-exist")).toBeUndefined();
  });
});

describe("parseDataset", () => {
  it("rejects malformed records and names the file", () => {
    expect(() => parseDataset("industries", industrySchema, [{ id: "x" }])).toThrow(/data\/industries\.json/);
  });
});
