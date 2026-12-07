import { IndustryLinkages } from "./linkages";
import { formatMillions } from "./linkages";
import { formatPeriod, formatValue, MEASURE_LABELS, yearOverYear } from "./observedFormat";
import { IndustryObserved, ObservedSeries } from "./observedTypes";
import { CompareResult, formatIndicator, formatWorldPeriod, WorldPulse } from "./world";

/** One fact handed to the model, with where it came from. */
export interface Evidence {
  /** Cited in the model's answer as [S1], [S2]... */
  id: string;
  text: string;
  source: string;
  kind: "observed" | "derived" | "estimated" | "forecast";
}

export const EVIDENCE_RULES = `An "Official data" section follows the profile. Its rules override the earlier ones where they differ:
- The items in it are official statistics and calculations on them. You may quote their figures, and no other figures.
- After every figure you use, give the item's id in square brackets, for example [S3].
- Items marked "forecast" are the publisher's projections and items marked "estimated" are modelled; say so when you use them.
- Items marked "derived" were calculated from official values by this application.
- Do not calculate new figures from the items, and do not extend them to other periods, places or industries.
- U.S. industry statistics describe NAICS categories, which may be broader or narrower than the profile; the item text says how they match.`;

const COMMODITIES = ["crude_oil_brent", "natural_gas_europe", "copper", "aluminum", "wheat_us_hrw", "gold"];
const MAX_ITEMS = 60;

const signed = (v: number, digits = 1) => {
  const r = Number(v.toFixed(digits));
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(digits)}%`;
};

const shortName = (short: string) => short.replace(" (IMF)", "").replace(/^[A-Z][a-z]/, (c) => c.toLowerCase());

function seriesFact(place: string, s: ObservedSeries, owner: string): { text: string; yoy: string | null } | null {
  const last = s.points[s.points.length - 1];
  if (!last) return null;
  const yoy = yearOverYear(s.points);
  return {
    text: `${place}: ${MEASURE_LABELS[s.measure].toLowerCase()}${owner} was ${formatValue(s.measure, last.value)} in ${formatPeriod(last.period, s.frequency)}.`,
    yoy: yoy == null ? null : `${place}: ${MEASURE_LABELS[s.measure].toLowerCase()} changed ${signed(yoy)} from a year earlier (${formatPeriod(last.period, s.frequency)}).`
  };
}

/** Turn what the application holds into a short, numbered list of facts. Nothing is added that is not on file. */
export function buildEvidence(input: {
  observed: IndustryObserved | null;
  linkages: IndustryLinkages | null;
  macro: CompareResult[];
  pulse: WorldPulse | null;
}): Evidence[] {
  const out: Omit<Evidence, "id">[] = [];
  const { observed, linkages, macro, pulse } = input;

  if (observed?.status === "ok") {
    for (const block of observed.naics.slice(0, 3)) {
      const place = `U.S. NAICS ${block.code} ${block.title} (${block.fit} match to the profile)`;
      const owner = block.ownership ? ` (${block.ownership.toLowerCase()} sector)` : "";
      for (const s of block.series) {
        const fact = seriesFact(place, s, owner);
        if (!fact || !observed.dataset) continue;
        out.push({ text: fact.text, source: `${observed.dataset.attribution}, ${observed.dataset.name}`, kind: "observed" });
        if (fact.yoy) out.push({ text: fact.yoy, source: `Calculated from ${observed.dataset.attribution}, ${observed.dataset.name}`, kind: "derived" });
      }
      if (block.annual && observed.annualDataset) {
        for (const s of block.annual.series) {
          const fact = seriesFact(place, s, "");
          if (fact) out.push({ text: fact.text, source: `${observed.annualDataset.attribution}, ${observed.annualDataset.name}`, kind: "observed" });
        }
      }
      const va = block.valueAdded;
      if (va?.industry && va.series && observed.valueAddedDataset) {
        const scope = va.industry.relation === "equivalent" ? place : `U.S. BEA industry ${va.industry.title}, which contains NAICS ${block.code} and other businesses`;
        const fact = seriesFact(scope, va.series, "");
        if (fact) out.push({ text: fact.text, source: `${observed.valueAddedDataset.attribution}, ${observed.valueAddedDataset.name}`, kind: "observed" });
      }
    }
  }

  if (linkages?.status === "ok" && linkages.dataset) {
    const source = `Calculated from ${linkages.dataset.attribution}, ${linkages.dataset.name}, ${linkages.year} benchmark`;
    for (const b of linkages.blocks.filter((x) => x.match !== "none").slice(0, 2)) {
      const scope = b.match === "broader" ? `U.S. BEA industry ${b.beaIndustries[0]?.title}, which contains NAICS ${b.naicsCode} and other businesses` : `U.S. NAICS ${b.naicsCode} ${b.naicsTitle}`;
      if (b.output != null && b.intermediate != null) {
        out.push({ text: `${scope}: output was ${formatMillions(b.output)} in ${linkages.year}, of which ${((b.intermediate / b.output) * 100).toFixed(0)}% was spent on inputs from other producers.`, source, kind: "derived" });
      }
      const list = (rows: typeof b.suppliers) => rows.filter((r) => r.share != null).slice(0, 4).map((r) => `${r.title} (${r.share!.toFixed(1)}%)`).join("; ");
      if (b.suppliers.length) out.push({ text: `${scope}: largest inputs in ${linkages.year}, as a share of purchased inputs: ${list(b.suppliers)}.`, source, kind: "derived" });
      if (b.customers.length) out.push({ text: `${scope}: largest buyers of its product in ${linkages.year}, as a share of all use: ${list(b.customers)}.`, source, kind: "derived" });
    }
  }

  for (const result of macro) {
    if (result.status !== "ok" || !result.indicator || !result.dataset) continue;
    const ind = result.indicator;
    for (const s of result.series) {
      const actual = s.points.filter((p) => !p.forecast);
      const last = actual[actual.length - 1];
      const source = `${result.dataset.attribution}, ${result.dataset.name}`;
      if (last) {
        out.push({
          text: `${s.country.name}: ${shortName(ind.short)} was ${formatIndicator(ind.format, last.value)} in ${formatWorldPeriod(last.period, s.frequency)}.`,
          source,
          kind: ind.infoState === "forecast" ? "estimated" : ind.infoState
        });
      }
      const projected = s.points.filter((p) => p.forecast).slice(0, 2);
      if (projected.length) {
        out.push({
          text: `${s.country.name}: ${shortName(ind.short)} is projected at ${projected.map((p) => `${formatIndicator(ind.format, p.value)} in ${formatWorldPeriod(p.period, s.frequency)}`).join(" and ")}.`,
          source,
          kind: "forecast"
        });
      }
    }
  }

  if (pulse?.status === "ok" && pulse.commodityDataset) {
    for (const key of COMMODITIES) {
      const c = pulse.commodities.find((x) => x.key === key);
      if (!c) continue;
      const year = c.yearChange == null ? "" : `, ${signed(c.yearChange)} from a year earlier`;
      out.push({
        text: `${c.name.replace(/, world price$/, "")}: world price was ${formatIndicator("price", c.latest.value)} ${c.unit} in ${formatWorldPeriod(c.latest.period, "monthly")}${year}.`,
        source: `${c.yearChange == null ? "" : "Price from, and change calculated from, "}${pulse.commodityDataset.attribution}, ${pulse.commodityDataset.name}`,
        kind: c.yearChange == null ? "observed" : "derived"
      });
    }
  }

  return out.slice(0, MAX_ITEMS).map((e, i) => ({ id: `S${i + 1}`, ...e }));
}

export function renderEvidence(evidence: Evidence[]): string {
  return `Official data (cite by id):\n${evidence.map((e) => `[${e.id}] (${e.kind}) ${e.text} Source: ${e.source}.`).join("\n")}`;
}

/** Ids the answer cites that were never supplied: a sign the model invented a source. */
export function unknownCitations(answer: string, evidence: Evidence[]): string[] {
  const known = new Set(evidence.map((e) => e.id));
  return [...new Set([...answer.matchAll(/\[(S\d+)\]/g)].map((m) => m[1]))].filter((id) => !known.has(id));
}
