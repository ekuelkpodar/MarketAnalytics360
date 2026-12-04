import { describe, expect, it } from "vitest";
import { getIndustriesList, getIndustryData, missingSections } from "../lib/dataLoader";
import { buildSnapshot, exportFilename, snapshotToMarkdown } from "../lib/exporters";

const now = new Date("2026-12-04T10:00:00Z");
const full = getIndustryData("automotive")!;
const sparse = getIndustryData(getIndustriesList().find((i) => missingSections(getIndustryData(i.id)!).length === 4)!.id)!;

describe("exporters", () => {
  it("builds a JSON snapshot that round-trips and records what is missing", () => {
    const snap = JSON.parse(JSON.stringify(buildSnapshot(sparse, null, now)));
    expect(snap.schemaVersion).toBe(1);
    expect(snap.generatedAt).toBe("2026-12-04T10:00:00.000Z");
    expect(snap.notAvailable).toHaveLength(4);
    expect(snap.industry.demographics).toBeNull();
    expect(snap.notice).toMatch(/without source citations/);
  });

  it("writes Markdown with the profile and marks missing sections", () => {
    const md = snapshotToMarkdown(buildSnapshot(full, null, now));
    expect(md).toContain(`# ${full.industry.name}`);
    expect(md).toContain(full.demographics!.customerSegments[0].name);
    expect(md).not.toContain("No data on file");

    const sparseMd = snapshotToMarkdown(buildSnapshot(sparse, null, now));
    expect(sparseMd.match(/No data on file/g)).toHaveLength(4);
  });

  it("includes agent output and labels inferences", () => {
    const md = snapshotToMarkdown(
      buildSnapshot(
        full,
        {
          model: "vendor/model",
          results: [
            { id: "a", title: "Analyst", focus: "f", output: { summary: "Sum", findings: [{ claim: "C1", basis: "inference" }], unknowns: ["U1"] } },
            { id: "b", title: "Risk", focus: "f", error: "boom" }
          ]
        },
        now
      )
    );
    expect(md).toContain("Model: vendor/model");
    expect(md).toContain("C1 _(inference)_");
    expect(md).toContain("U1");
    expect(md).toContain("_Failed: boom_");
  });

  it("names files by industry and date", () => {
    expect(exportFilename("automotive", "md", now)).toBe("market360-automotive-2026-12-04.md");
  });
});
