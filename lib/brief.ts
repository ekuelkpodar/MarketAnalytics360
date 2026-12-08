import { QUADRANTS, WorldSummary } from "./overview";
import { RiskMap } from "./risk";
import { formatIndicator, formatWorldPeriod } from "./world";

// A written summary of the state of the world economy. Every sentence is assembled by the fixed
// rules below from figures already on file; no language model is involved and nothing is
// interpreted. Where a figure is missing, its sentence is left out.

export interface BriefItem { text: string; href?: string }
export interface BriefSection { id: string; title: string; items: BriefItem[] }

const pct = (v: number, digits = 1) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
const points = (v: number) => `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} points`;
const direction = (now: number, before: number) => (now > before ? "up from" : now < before ? "down from" : "the same as");
const n = (count: number) => (count === 0 ? "none is" : count === 1 ? "1 is" : `${count} are`);
const list = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

export function buildBrief(summary: WorldSummary, risk: RiskMap | null): BriefSection[] {
  const sections: BriefSection[] = [];
  const head = (id: string) => summary.headlines.find((h) => h.id === id);

  const big: BriefItem[] = [];
  const growth = head("weo_gdp_growth");
  const inflation = head("weo_inflation");
  if (growth) {
    big.push({
      text: `The IMF projects world growth of ${pct(growth.value)} in ${growth.period.slice(0, 4)}${growth.previous ? `, ${direction(growth.value, growth.previous.value)} ${pct(growth.previous.value)} ${growth.previous.label}` : ""}.`,
      href: "/world?indicator=weo_gdp_growth"
    });
  }
  if (inflation) {
    big.push({
      text: `It projects world inflation of ${pct(inflation.value)} in ${inflation.period.slice(0, 4)}${inflation.previous ? `, ${direction(inflation.value, inflation.previous.value)} ${pct(inflation.previous.value)} ${inflation.previous.label}` : ""}.`,
      href: "/world?indicator=weo_inflation"
    });
  }
  for (const [id, what] of [["policy_rate", "policy rate"], ["cpi_inflation", "inflation rate"], ["bond_yield_10y", "ten-year government bond yield"]] as const) {
    const h = head(id);
    if (!h) continue;
    big.push({
      text: `The middle ${what} across economies on file is ${formatIndicator(h.format, h.value)} (${formatWorldPeriod(h.period, h.frequency)})${h.previous ? (h.value === h.previous.value ? `, unchanged from ${h.previous.label}` : `, ${direction(h.value, h.previous.value)} ${formatIndicator(h.format, h.previous.value)} ${h.previous.label}`) : ""}.`,
      href: `/world?indicator=${id}`
    });
  }
  const stress = head("financial_stress");
  if (stress) big.push({ text: `Financial market stress in the United States reads ${stress.value} on the ECB's scale (${formatWorldPeriod(stress.period, "monthly")}); ${stress.note.split("; ").slice(1).join("; ")}.`, href: "/world?indicator=financial_stress" });
  const oil = head("oil");
  if (oil) {
    const change = oil.previous && oil.previous.value ? (oil.value / oil.previous.value - 1) * 100 : null;
    big.push({
      text: `Brent crude oil is at ${formatIndicator(oil.format, oil.value)} US dollars a barrel (${formatWorldPeriod(oil.period, "monthly")})${change == null ? "" : `, ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(0)}% on a year earlier`}.`
    });
  }
  if (big.length) sections.push({ id: "headline", title: "The big numbers", items: big });

  const wide = summary.breadth.flatMap((b) => {
    const last = b.points[b.points.length - 1];
    const before = b.points[b.points.length - 1 - (b.frequency === "monthly" ? 12 : 4)];
    return last ? [{
      text: `${b.label}: true of ${last.value.toFixed(0)}% of ${last.count} reporting economies in ${formatWorldPeriod(last.period, b.frequency)}${before ? `, against ${before.value.toFixed(0)}% a year earlier` : ""}.`
    }] : [];
  });
  if (wide.length) sections.push({ id: "breadth", title: "How widespread", items: wide });

  if (summary.policy.length) {
    const count = (s: string) => summary.policy.filter((p) => p.stance === s).length;
    const newest = summary.policy.map((p) => p.lastMove?.period ?? "").sort().pop();
    const latest = summary.policy.filter((p) => p.lastMove && p.lastMove.period === newest);
    const items: BriefItem[] = [{ text: `Of ${summary.policy.length} central banks on file, ${n(count("raising"))} raising rates, ${n(count("cutting"))} cutting and ${n(count("on hold"))} on hold.`, href: "/overview" }];
    if (latest.length && newest) {
      items.push({
        text: `Moves in ${formatWorldPeriod(newest, "monthly")}: ${list(latest.slice(0, 8).map((p) => `${p.name} ${points(p.lastMove!.change)} to ${p.rate.toFixed(2)}%`))}${latest.length > 8 ? `, and ${latest.length - 8} more` : ""}.`
      });
    }
    sections.push({ id: "policy", title: "Central banks", items });
  }

  const regions = summary.regions.filter((r) => r.growth != null && r.economies >= 3);
  if (regions.length >= 2 && summary.cycle.year) {
    const sorted = [...regions].sort((a, b) => b.growth! - a.growth!);
    const [top, bottom] = [sorted[0], sorted[sorted.length - 1]];
    const slowing = [...regions].filter((r) => r.slowing != null).sort((a, b) => b.slowing! - a.slowing!)[0];
    const items: BriefItem[] = [{
      text: `By the middle economy in each region, growth in ${summary.cycle.year} is projected to be fastest in ${top.region} (${pct(top.growth!)}) and slowest in ${bottom.region} (${pct(bottom.growth!)}).`
    }];
    if (slowing) items.push({ text: `Slowing is most widespread in ${slowing.region}, where ${slowing.slowing!.toFixed(0)}% of economies are projected to grow less than the year before.` });
    const all = summary.cycle.points;
    if (all.length) {
      items.push({
        text: `Against their own ten-year averages, of ${all.length} economies: ${list(QUADRANTS.map((q) => `${all.filter(q.test).length} have ${q.label.replace(" than usual", "").replace(", ", " with ").toLowerCase()}`))}.`,
        href: "/overview"
      });
    }
    sections.push({ id: "regions", title: "Regions and the cycle", items });
  }

  if (risk?.status === "ok" && risk.rows.length) {
    const worse = risk.rows.filter((r) => r.crossedBefore != null && r.crossed > r.crossedBefore);
    const better = risk.rows.filter((r) => r.crossedBefore != null && r.crossed < r.crossedBefore);
    const top = risk.rows.slice(0, 5);
    const items: BriefItem[] = [
      { text: `Of ${risk.rows.length} economies checked against eight rules of thumb, ${worse.length} cross more lines than a year earlier and ${better.length} cross fewer.`, href: "/risk" },
      { text: `Most lines crossed: ${list(top.map((r) => `${r.name} (${r.crossed} of ${r.made})`))}. These are mechanical checks, not ratings.`, href: "/risk" }
    ];
    const jumped = [...worse].sort((a, b) => (b.crossed - b.crossedBefore!) - (a.crossed - a.crossedBefore!)).slice(0, 5);
    if (jumped.length) items.push({ text: `Largest increases over the year: ${list(jumped.map((r) => `${r.name} (${r.crossedBefore} to ${r.crossed})`))}.` });
    sections.push({ id: "pressure", title: "Pressure points", items });
  }

  // Policy rate moves are already in the central banks section.
  const other = summary.changes.filter((c) => c.kind !== "policy_rate" || !summary.policy.length);
  if (other.length) {
    sections.push({ id: "changes", title: "What else changed", items: other.map((c) => ({ text: `${c.title}. ${c.detail}.`.replace(/\.\./g, "."), ...(c.countryIso3 ? { href: `/world?country=${c.countryIso3}` } : {}) })) });
  }
  return sections;
}

export function briefToMarkdown(sections: BriefSection[], date: string, sources: string[]): string {
  const body = sections.map((s) => `## ${s.title}\n\n${s.items.map((i) => `- ${i.text}`).join("\n")}`).join("\n\n");
  return `# World economy brief, ${date}\n\nBuilt by fixed rules from published figures on file. No language model is involved and no commentary is added.\n\n${body}\n\nSources: ${sources.join("; ")}.\n`;
}
