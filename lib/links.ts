import { WorldStatus } from "./world";

// How economies are tied together through goods trade: who sells to whom, who relies on whom,
// and how concentrated each economy's partners are. Shares are calculated here from the
// reporting countries' own declarations.

export type TradeFlow = "export" | "import";
export interface LinkSource { name: string; attribution: string; url: string; lastSuccess: string | null }

/** One reported flow in the latest year the reporter has on file. Partner "WLD" is the reporter's total. */
export interface MatrixRow { reporter: string; partner: string; flow: TradeFlow; value: number; year: number }

export interface PartnerRow { iso3: string; name: string; value: number; share: number | null }
export interface DependenceRow { iso3: string; name: string; year: number; value: number; shareOfTotal: number | null; shareOfGdp: number | null }

export interface Concentration {
  partners: number;
  top: { iso3: string; share: number } | null;
  topThree: number | null;
  /** Sum of squared partner shares, 0 to 1. Above 0.25 is usually called highly concentrated. */
  hhi: number | null;
}
export interface ConcentrationRow extends Concentration { iso3: string; name: string; region: string | null; year: number; topName: string | null }

export interface GlobalLinks {
  status: WorldStatus;
  countries: { iso3: string; name: string; reports: boolean }[];
  flows: { from: string; fromName: string; to: string; toName: string; value: number; year: number }[];
  concentration: { export: ConcentrationRow[]; import: ConcentrationRow[] };
  sources: LinkSource[];
}

/** Cross-border bank lending at the end of one quarter, from the countries whose banks report to the BIS. */
export interface BankLinks {
  period: string;
  /** Banks abroad that are owed money by this country's residents, with each lender's share of the reported total. */
  lenders: PartnerRow[];
  /** What all reporting countries' banks together are owed by this country's residents. */
  owedTotal: number | null;
  /** Where this country's own banks have lent; empty when its banks do not report. */
  borrowers: PartnerRow[];
  lentTotal: number | null;
}

export interface CountryLinks {
  status: WorldStatus;
  country: { iso3: string; name: string } | null;
  /** The year of the country's own declaration; null when it does not report and the partner lists are empty. */
  year: number | null;
  exports: { total: number | null; partners: PartnerRow[]; concentration: Concentration };
  imports: { total: number | null; partners: PartnerRow[]; concentration: Concentration };
  /** Economies ranked by the share of their exports sold to this country. */
  sellers: DependenceRow[];
  /** Economies ranked by the share of their imports bought from this country. */
  buyers: DependenceRow[];
  banks: BankLinks | null;
  sources: LinkSource[];
}

export const HIGH_CONCENTRATION = 0.25;

/** Shares of a total, the largest partner, the largest three and the Herfindahl index. */
export function concentrationOf(partners: { iso3: string; value: number }[], total: number | null): Concentration {
  const sum = partners.reduce((s, p) => s + p.value, 0);
  // A declared total smaller than the partners listed would give shares above 100%; fall back to the sum.
  const base = total && total >= sum * 0.999 ? total : sum;
  if (!(base > 0) || partners.length === 0) return { partners: partners.length, top: null, topThree: null, hhi: null };
  const shares = partners.map((p) => ({ iso3: p.iso3, share: (p.value / base) * 100 })).sort((a, b) => b.share - a.share);
  return {
    partners: partners.length,
    top: shares[0],
    topThree: shares.slice(0, 3).reduce((s, p) => s + p.share, 0),
    hhi: shares.reduce((s, p) => s + (p.share / 100) ** 2, 0)
  };
}

/** Rank counterparties by value and give each one's share of a total; without a total, of their own sum. */
export function sharesOf(rows: { iso3: string; name: string; value: number }[], total: number | null, limit: number): PartnerRow[] {
  const sum = rows.reduce((s, r) => s + r.value, 0);
  const base = total && total >= sum * 0.999 ? total : sum;
  return [...rows].sort((a, b) => b.value - a.value).slice(0, limit).map((r) => ({ ...r, share: base > 0 ? (r.value / base) * 100 : null }));
}

/** Each reporter's partner concentration for one flow, most concentrated first. */
export function concentrationRows(matrix: MatrixRow[], flow: TradeFlow, meta: Map<string, { name: string; region: string | null }>): ConcentrationRow[] {
  const by = new Map<string, { year: number; total: number | null; partners: { iso3: string; value: number }[] }>();
  for (const r of matrix) {
    if (r.flow !== flow) continue;
    const e = by.get(r.reporter) ?? { year: r.year, total: null, partners: [] };
    if (r.partner === "WLD") e.total = r.value;
    else e.partners.push({ iso3: r.partner, value: r.value });
    by.set(r.reporter, e);
  }
  return [...by.entries()]
    .flatMap(([iso3, e]) => {
      const c = concentrationOf(e.partners, e.total);
      const m = meta.get(iso3);
      return m && c.hhi != null ? [{ ...c, iso3, name: m.name, region: m.region, year: e.year, topName: c.top ? meta.get(c.top.iso3)?.name ?? c.top.iso3 : null }] : [];
    })
    .sort((a, b) => b.hhi! - a.hhi!);
}

// ---------- a market buying less, followed one step further ----------

export interface SpilloverRow {
  iso3: string;
  name: string;
  gdp: number | null;
  /** Lost sales to the market itself. */
  firstUsd: number;
  /** Lost sales to the other economies, whose own income fell in the first round. */
  secondUsd: number;
  firstPctGdp: number | null;
  secondPctGdp: number | null;
}

export const SPILLOVER_ASSUMPTIONS = [
  "First round: goods exports to the chosen market fall by the stated percentage, as in the table above.",
  "Second round: each economy that lost sales cuts its own goods imports from every partner by the same percentage as its first-round loss is of its GDP. That is a one-for-one link between income and imports, with no multiplier.",
  "The chain is stopped after the second round. Later rounds, prices, exchange rates, policy responses and redirected trade are not modelled.",
  "Exports are counted at full sales value, which overstates the effect on GDP; services are not counted."
];

/**
 * First-round losses from a market importing less, then the second-round losses as the affected
 * economies import less from each other. Economies without GDP on file pass nothing on.
 */
export function spillover(matrix: MatrixRow[], market: string, dropPct: number, gdp: Map<string, number>, names: Map<string, string>): SpilloverRow[] {
  const exports = matrix.filter((r) => r.flow === "export" && r.partner !== "WLD");
  const first = new Map<string, number>();
  for (const r of exports) if (r.partner === market && r.reporter !== market) first.set(r.reporter, (r.value * dropPct) / 100);
  const hit = new Map<string, number>(); // share of GDP lost in the first round, as a fraction
  for (const [iso3, loss] of first) {
    const g = gdp.get(iso3);
    if (g) hit.set(iso3, loss / g);
  }
  const second = new Map<string, number>();
  for (const r of exports) {
    const h = hit.get(r.partner);
    if (!h || r.reporter === market || r.partner === market) continue;
    second.set(r.reporter, (second.get(r.reporter) ?? 0) + r.value * h);
  }
  return [...new Set([...first.keys(), ...second.keys()])]
    .map((iso3) => {
      const g = gdp.get(iso3) ?? null;
      const a = first.get(iso3) ?? 0;
      const b = second.get(iso3) ?? 0;
      return { iso3, name: names.get(iso3) ?? iso3, gdp: g, firstUsd: a, secondUsd: b, firstPctGdp: g ? (a / g) * 100 : null, secondPctGdp: g ? (b / g) * 100 : null };
    })
    .sort((x, y) => ((y.firstPctGdp ?? -1) + (y.secondPctGdp ?? 0)) - ((x.firstPctGdp ?? -1) + (x.secondPctGdp ?? 0)));
}
