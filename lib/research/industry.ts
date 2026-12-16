/**
 * Industry engines: classification (mapping to return portfolios), regime-conditional
 * performance, factor exposures, structural hypotheses and resilience scores.
 *
 * Evidence comes from U.S.-listed stock portfolios (Kenneth R. French, SIC-based). An industry's
 * evidence is only as good as its mapping: 'proxy' rows are shown with that label and never
 * treated as direct measurements. Unmapped industries show 'insufficient evidence' plus their
 * structural hypotheses.
 */
import mappingJson from "../../data/taxonomy/industry_ff49.json";
import tagsJson from "../../data/regimes/exposure_tags.json";
import { MonthRegimes, eventRegimes, TAXONOMY } from "./regimes";
import { combine, diff, pctChange, Values } from "./panel";
import { autocorrelation, benjaminiHochberg, mean, median, neweyWestSeOfMean, ols, sd, skewKurt, twoSidedP, vif } from "./stats";

export const INDUSTRY_MODEL_VERSION = "industry-regime-1.0";
export const FDR_Q = 0.1;
export const MIN_MONTHS = 24;
export const MIN_EPISODES = 2;
export const STRONG_PP = 5; // annualized percentage points relative to the market

export type Fit = "exact" | "partial" | "proxy" | "unavailable";
export type IndustryMapping = {
  industryId: string; portfolios: string[]; fit: Fit; confidence: string; tags: string[]; rationale: string; period: string; coverage: string; overlapGroup?: string;
};
export const MAPPING = (mappingJson as unknown as { taxonomyVersion: string; mappings: IndustryMapping[] });
export const EXPOSURE_TAGS = tagsJson as unknown as { dimensions: Record<string, string>; tags: Record<string, { signs: Record<string, number>; rationale: string }> };

export const mappingFor = (industryId: string) => MAPPING.mappings.find((m) => m.industryId === industryId) ?? null;
export const portfolioKey = (ports: string[]) => [...ports].sort().join("+");

/** Equal-weight combination of portfolio returns; a month is missing unless every portfolio has it. */
export function combinedReturns(ports: string[], returns: Record<string, Values>): Values | null {
  if (!ports.length || ports.some((p) => !returns[p])) return null;
  const n = returns[ports[0]].length;
  return Array.from({ length: n }, (_, i) => {
    const xs = ports.map((p) => returns[p][i]);
    return xs.some((x) => x === null) ? null : (xs as number[]).reduce((a, b) => a + b, 0) / xs.length;
  });
}

// ------------------------------------------------------------------ regime membership

export type Membership = Record<string, boolean[]>;

/** Which months belong to each regime, from the classified U.S. history plus event labels. */
export function membership(history: MonthRegimes[]): Membership {
  const ids = TAXONOMY.regimes.map((r) => r.id);
  const out: Membership = Object.fromEntries(ids.map((id) => [id, history.map(() => false)]));
  history.forEach((h, i) => {
    const active = new Set([h.quadrant, h.monetary, h.credit, h.volatility, h.secular, ...h.flags, ...eventRegimes(h.month, "USA").map((e) => e.regime)]);
    for (const id of ids) if (active.has(id)) out[id][i] = true;
  });
  return out;
}

function episodes(flags: boolean[], from: number, to: number): number {
  let n = 0;
  for (let i = from; i <= to; i++) if (flags[i] && (i === from || !flags[i - 1])) n++;
  return n;
}

// ------------------------------------------------------------------ regime matrix

export type Classification = "strong_positive" | "positive" | "neutral" | "negative" | "strong_negative" | "insufficient";

export type Cell = {
  regime: string;
  months: number;
  episodes: number;
  period: string | null;
  relativeMean: number | null; // annualized pp vs market
  relativeMedian: number | null;
  relativeSd: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  p: number | null;
  discovery: boolean; // Benjamini-Hochberg at FDR_Q across every tested cell
  absoluteMean: number | null; // annualized nominal %
  realMean: number | null; // annualized real %
  marketMean: number | null;
  classification: Classification;
};

export type SeriesStats = { key: string; cells: Cell[]; firstMonth: string | null };

const ann = (m: number) => m * 12;

function cellFor(regime: string, flags: boolean[], months: string[], ret: Values, market: Values, inflation: Values): Omit<Cell, "discovery" | "classification"> {
  const idx: number[] = [];
  for (let i = 0; i < months.length; i++) if (flags[i] && ret[i] !== null && market[i] !== null) idx.push(i);
  const base = { regime, months: idx.length, episodes: idx.length ? episodes(flags.map((f, i) => f && ret[i] !== null), idx[0], idx[idx.length - 1]) : 0, period: idx.length ? `${months[idx[0]]} to ${months[idx[idx.length - 1]]}` : null };
  if (idx.length < MIN_MONTHS) return { ...base, relativeMean: null, relativeMedian: null, relativeSd: null, ciLow: null, ciHigh: null, p: null, absoluteMean: null, realMean: null, marketMean: null };
  const rel = idx.map((i) => (ret[i] as number) - (market[i] as number));
  const abs = idx.map((i) => ret[i] as number);
  const real = idx.map((i) => (inflation[i] !== null ? (ret[i] as number) - (inflation[i] as number) : NaN)).filter(Number.isFinite);
  const se = neweyWestSeOfMean(rel, 6);
  const m = mean(rel);
  return {
    ...base,
    relativeMean: ann(m), relativeMedian: ann(median(rel)), relativeSd: sd(rel) * Math.sqrt(12),
    ciLow: ann(m - 1.96 * se), ciHigh: ann(m + 1.96 * se), p: twoSidedP(m / se),
    absoluteMean: ann(mean(abs)), realMean: real.length ? ann(mean(real)) : null, marketMean: ann(mean(idx.map((i) => market[i] as number)))
  };
}

function classifyCell(c: Omit<Cell, "classification">): Classification {
  if (c.relativeMean === null || c.months < MIN_MONTHS || c.episodes < MIN_EPISODES) return "insufficient";
  if (!c.discovery) return "neutral";
  if (c.relativeMean >= STRONG_PP) return "strong_positive";
  if (c.relativeMean > 0) return "positive";
  if (c.relativeMean <= -STRONG_PP) return "strong_negative";
  return "negative";
}

export function regimeStats(series: Record<string, Values>, months: string[], market: Values, inflationMonthly: Values, member: Membership, regimes: string[]): SeriesStats[] {
  const raw = Object.entries(series).map(([key, ret]) => ({
    key, firstMonth: months[ret.findIndex((x) => x !== null)] ?? null,
    cells: regimes.map((r) => cellFor(r, member[r] ?? months.map(() => false), months, ret, market, inflationMonthly))
  }));
  const ps = raw.flatMap((s) => s.cells.map((c) => (c.p ?? NaN)));
  const disc = benjaminiHochberg(ps, FDR_Q);
  let k = 0;
  return raw.map((s) => ({
    key: s.key, firstMonth: s.firstMonth,
    cells: s.cells.map((c) => {
      const withD = { ...c, discovery: disc[k++] };
      return { ...withD, classification: classifyCell(withD) };
    })
  }));
}

// ------------------------------------------------------------------ factor exposures

export type FactorInputs = { months: string[]; mktExcess: Values; rf: Values; cpi: Values; gs10: Values; baa: Values; aaa: Values; oil: Values; ip: Values };

export const FACTORS = [
  { id: "market", label: "Market excess return", unit: "per 1% market excess return" },
  { id: "inflation", label: "Change in annual inflation", unit: "% return per 1 point" },
  { id: "rates", label: "Change in 10-year Treasury yield", unit: "% return per 1 point" },
  { id: "credit", label: "Change in Baa–Aaa spread", unit: "% return per 1 point" },
  { id: "oil", label: "Oil price change", unit: "% return per 1% oil move" },
  { id: "growth", label: "Industrial production growth", unit: "% return per 1% monthly output growth" }
] as const;

export function factorMatrix(f: FactorInputs): { months: string[]; rows: (number[] | null)[] } {
  const infl = diff(pctChange(f.cpi, 12), 1);
  const rates = diff(f.gs10, 1);
  const spread = diff(combine(f.baa, f.aaa, (a, b) => a - b), 1);
  const oil = pctChange(f.oil, 1);
  const ip = pctChange(f.ip, 1);
  const rows = f.months.map((_, i) => {
    const xs = [f.mktExcess[i], infl[i], rates[i], spread[i], oil[i], ip[i]];
    return xs.some((x) => x === null) ? null : [1, ...(xs as number[])];
  });
  return { months: f.months, rows };
}

export type Exposure = {
  key: string;
  n: number;
  period: string;
  r2: number;
  holdoutR2: number | null;
  coefficients: { factor: string; beta: number; se: number; ciLow: number; ciHigh: number; p: number; discovery: boolean; firstHalf: number | null; secondHalf: number | null; vif: number }[];
  residualAutocorrelation: number;
  residualSkew: number;
  residualExcessKurtosis: number;
};

const HOLDOUT_START = "2000-01";

export function exposures(series: Record<string, Values>, f: FactorInputs): Exposure[] {
  const { rows } = factorMatrix(f);
  const out: (Omit<Exposure, "coefficients"> & { coefficients: Omit<Exposure["coefficients"][number], "discovery">[] })[] = [];
  for (const [key, ret] of Object.entries(series)) {
    const idx = f.months.map((_, i) => (rows[i] && ret[i] !== null && f.rf[i] !== null ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 120) continue;
    const X = idx.map((i) => rows[i] as number[]);
    const y = idx.map((i) => (ret[i] as number) - (f.rf[i] as number));
    const fit = ols(X, y, 6);
    if (!fit) continue;
    const half = Math.floor(idx.length / 2);
    const a = ols(X.slice(0, half), y.slice(0, half), 6);
    const b = ols(X.slice(half), y.slice(half), 6);
    const train = idx.map((i, k) => (f.months[i] < HOLDOUT_START ? k : -1)).filter((k) => k >= 0);
    const test = idx.map((i, k) => (f.months[i] >= HOLDOUT_START ? k : -1)).filter((k) => k >= 0);
    let holdoutR2: number | null = null;
    if (train.length >= 120 && test.length >= 60) {
      const tf = ols(train.map((k) => X[k]), train.map((k) => y[k]), 0);
      if (tf) {
        const pred = test.map((k) => X[k].reduce((s, x, j) => s + x * tf.coef[j], 0));
        const yt = test.map((k) => y[k]);
        const my = mean(yt);
        holdoutR2 = 1 - yt.reduce((s, v, j) => s + (v - pred[j]) ** 2, 0) / yt.reduce((s, v) => s + (v - my) ** 2, 0);
      }
    }
    const vifs = vif(X);
    const sk = skewKurt(fit.residuals);
    out.push({
      key, n: fit.n, period: `${f.months[idx[0]]} to ${f.months[idx[idx.length - 1]]}`, r2: fit.r2, holdoutR2,
      coefficients: FACTORS.map((fac, j) => ({
        factor: fac.id, beta: fit.coef[j + 1], se: fit.se[j + 1], ciLow: fit.coef[j + 1] - 1.96 * fit.se[j + 1], ciHigh: fit.coef[j + 1] + 1.96 * fit.se[j + 1],
        p: fit.p[j + 1], firstHalf: a ? a.coef[j + 1] : null, secondHalf: b ? b.coef[j + 1] : null, vif: vifs[j]
      })),
      residualAutocorrelation: autocorrelation(fit.residuals), residualSkew: sk.skew, residualExcessKurtosis: sk.excessKurtosis
    });
  }
  const ps = out.flatMap((e) => e.coefficients.map((c) => c.p));
  const disc = benjaminiHochberg(ps, FDR_Q);
  let k = 0;
  return out.map((e) => ({ ...e, coefficients: e.coefficients.map((c) => ({ ...c, discovery: disc[k++] })) }));
}

// ------------------------------------------------------------------ structural hypotheses

export type Hypothesis = { dimension: string; label: string; sign: number | "mixed"; tags: string[]; rationale: string[] };

export function hypotheses(tags: string[]): Hypothesis[] {
  const acc = new Map<string, { signs: number[]; tags: string[]; rationale: string[] }>();
  for (const t of tags) {
    const def = EXPOSURE_TAGS.tags[t];
    if (!def) continue;
    for (const [dim, s] of Object.entries(def.signs)) {
      const a = acc.get(dim) ?? { signs: [], tags: [], rationale: [] };
      a.signs.push(s);
      a.tags.push(t);
      if (!a.rationale.includes(def.rationale)) a.rationale.push(def.rationale);
      acc.set(dim, a);
    }
  }
  return Object.keys(EXPOSURE_TAGS.dimensions).filter((d) => acc.has(d)).map((d) => {
    const a = acc.get(d)!;
    const nonzero = [...new Set(a.signs.filter((s) => s !== 0))];
    return { dimension: d, label: EXPOSURE_TAGS.dimensions[d], sign: nonzero.length > 1 ? "mixed" : nonzero[0] ?? 0, tags: a.tags, rationale: a.rationale };
  });
}

// ------------------------------------------------------------------ resilience

export const RESILIENCE_COMPONENTS = [
  { id: "inflation", label: "Inflation resilience", basis: "relative return in persistent high inflation and stagflation months", measured: true },
  { id: "rates", label: "Interest-rate resilience", basis: "sensitivity to changes in the 10-year yield (higher is better)", measured: true },
  { id: "credit", label: "Credit resilience", basis: "sensitivity to changes in the Baa–Aaa spread (higher is better)", measured: true },
  { id: "recession", label: "Recession resilience (investment returns)", basis: "relative return in NBER recession months", measured: true },
  { id: "drawdown", label: "Financial-market resilience", basis: "worst peak-to-trough fall of the industry portfolio", measured: true },
  { id: "diversification", label: "Cross-regime diversification", basis: "share of tested regimes without a significant negative result", measured: true },
  { id: "demand", label: "Economic demand resilience", basis: "industry output and employment through cycles: not available as long history in this release", measured: false },
  { id: "operating", label: "Operating profitability resilience", basis: "company fundamentals (margins, cash flow): not ingested", measured: false },
  { id: "supply_chain", label: "Supply-chain resilience", basis: "structural hypothesis only", measured: false },
  { id: "geopolitical", label: "Geopolitical resilience", basis: "structural hypothesis only", measured: false }
] as const;

export type ResilienceRow = { key: string; scores: Record<string, number | null>; raw: Record<string, number | null> };

/** Percentile rank (0-100) of each series on each measured component; higher = more resilient. */
export function resilience(stats: SeriesStats[], expo: Exposure[], drawdown: Record<string, number>): ResilienceRow[] {
  const rawRows = stats.map((s) => {
    const cell = (r: string) => s.cells.find((c) => c.regime === r);
    const inflCells = ["persistent_high_inflation", "stagflation"].map(cell).filter((c) => c && c.relativeMean !== null) as Cell[];
    const e = expo.find((x) => x.key === s.key);
    const coef = (f: string) => e?.coefficients.find((c) => c.factor === f)?.beta ?? null;
    const tested = s.cells.filter((c) => c.classification !== "insufficient");
    return {
      key: s.key,
      raw: {
        inflation: inflCells.length ? mean(inflCells.map((c) => c.relativeMean as number)) : null,
        rates: coef("rates"),
        credit: coef("credit"),
        recession: cell("recession")?.relativeMean ?? null,
        drawdown: drawdown[s.key] ?? null,
        diversification: tested.length >= 5 ? tested.filter((c) => !["negative", "strong_negative"].includes(c.classification)).length / tested.length : null
      } as Record<string, number | null>
    };
  });
  const comps = Object.keys(rawRows[0]?.raw ?? {});
  return rawRows.map((r) => ({
    key: r.key, raw: r.raw,
    scores: Object.fromEntries(comps.map((c) => {
      const v = r.raw[c];
      if (v === null) return [c, null];
      const all = rawRows.map((x) => x.raw[c]).filter((x): x is number => x !== null);
      // mid-rank, so ties share the same score
      const below = all.filter((x) => x < v).length;
      const ties = all.filter((x) => x === v).length - 1;
      return [c, Math.round(((below + ties / 2) / Math.max(all.length - 1, 1)) * 100)];
    }))
  }));
}

/** Weighted composite. Null when any weighted component is missing: such industries are not ranked. */
export function composite(scores: Record<string, number | null>, weights: Record<string, number>): number | null {
  let s = 0;
  let w = 0;
  for (const [k, wt] of Object.entries(weights)) {
    if (!wt) continue;
    const v = scores[k];
    if (v === null || v === undefined) return null;
    s += v * wt;
    w += wt;
  }
  return w > 0 ? s / w : null;
}

export function maxDrawdownOf(ret: Values): number | null {
  let w = 1;
  let peak = 1;
  let dd = 0;
  let any = false;
  for (const r of ret) {
    if (r === null) continue;
    any = true;
    w *= 1 + r / 100;
    peak = Math.max(peak, w);
    dd = Math.min(dd, w / peak - 1);
  }
  return any ? dd * 100 : null;
}
