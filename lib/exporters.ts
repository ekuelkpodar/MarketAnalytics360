import { AgentResult } from "./agents";
import { missingSections } from "./dataLoader";
import { IndustryDataBundle } from "./domainTypes";

export interface Snapshot {
  schemaVersion: 1;
  generatedAt: string;
  industry: IndustryDataBundle;
  notAvailable: string[];
  ai: { model: string | null; results: AgentResult[] } | null;
  notice: string;
}

export const SNAPSHOT_NOTICE =
  "Industry profiles are curated qualitative summaries without source citations. AI output is generated from that profile and is not verified.";

export function buildSnapshot(
  bundle: IndustryDataBundle,
  ai: Snapshot["ai"] = null,
  now: Date = new Date()
): Snapshot {
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    industry: bundle,
    notAvailable: missingSections(bundle),
    ai,
    notice: SNAPSHOT_NOTICE
  };
}

const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "_None on file._");
const NO_DATA = "_No data on file for this industry._";

export function snapshotToMarkdown(snapshot: Snapshot): string {
  const { industry, demographics, macro, indicators, riskProfile } = snapshot.industry;
  const out: string[] = [];

  out.push(`# ${industry.name}`, "", `_${industry.category} · generated ${snapshot.generatedAt}_`, "", `> ${snapshot.notice}`, "");
  out.push(industry.description, "");
  out.push("## Business models", list(industry.businessModels), "");
  out.push("## Revenue drivers", list(industry.revenueDrivers), "");
  out.push("## Cost drivers", list(industry.costDrivers), "");
  out.push("## Segments", list(industry.segments), "");
  out.push(
    "## Value chain",
    list(industry.valueChain.map((s) => `**${s.stage}** (margin: ${s.marginProfile}): ${s.description}`)),
    ""
  );

  out.push("## Customer segments");
  out.push(
    demographics
      ? list(demographics.customerSegments.map((s) => `${s.name} (${s.type}): ${s.share}% (uncited estimate)`))
      : NO_DATA,
    ""
  );

  out.push("## Macro environment");
  if (macro) {
    const groups: [string, string[]][] = [
      ["Political", macro.political],
      ["Economic", macro.economic],
      ["Social", macro.social],
      ["Technological", macro.technological],
      ["Environmental", macro.environmental],
      ["Legal", macro.legal]
    ];
    groups.forEach(([label, items]) => out.push(`### ${label}`, list(items), ""));
  } else {
    out.push(NO_DATA, "");
  }

  out.push("## Indicators");
  if (indicators) {
    out.push("### Leading", list(indicators.leadingIndicators.map((i) => `**${i.name}**: ${i.description}`)), "");
    out.push("### Lagging", list(indicators.laggingIndicators.map((i) => `**${i.name}**: ${i.description}`)), "");
  } else {
    out.push(NO_DATA, "");
  }

  out.push("## Risks and opportunities");
  if (riskProfile) {
    out.push("### Risks", list(riskProfile.risks.map((r) => `${r.item} (impact: ${r.impact})`)), "");
    out.push("### Opportunities", list(riskProfile.opportunities), "");
  } else {
    out.push(NO_DATA, "");
  }

  if (snapshot.ai?.results.length) {
    out.push(`## AI analysis`, "", `_Model: ${snapshot.ai.model ?? "unknown"}. Generated, not verified._`, "");
    snapshot.ai.results.forEach((r) => {
      out.push(`### ${r.title}`);
      if (r.error) out.push(`_Failed: ${r.error}_`, "");
      else if (r.output) {
        out.push(r.output.summary, "");
        if (r.output.findings.length)
          out.push(list(r.output.findings.map((f) => `${f.claim} _(${f.basis === "inference" ? "inference" : "from profile"})_`)), "");
        if (r.output.unknowns.length) out.push("**Not answerable from the profile:**", list(r.output.unknowns), "");
      } else out.push(r.raw ?? "", "");
    });
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function exportFilename(industryId: string, ext: string, now: Date = new Date()): string {
  return `market360-${industryId}-${now.toISOString().slice(0, 10)}.${ext}`;
}

/** Browser only: save text as a file. */
export function downloadText(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
