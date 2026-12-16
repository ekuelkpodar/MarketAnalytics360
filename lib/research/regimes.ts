/**
 * Level 1 regime engine: transparent rules on monthly data. Each call reports the inputs it used,
 * their dates, thresholds and the reason for the result. Every threshold that depends on history
 * (bands, percentiles) is measured only on data before the month being classified, so the
 * history of calls is what the rules would have said at the time with the data as now published.
 * Revisions are not replayed: these sources are kept from the day we first retrieved them.
 */
import taxonomyJson from "../../data/regimes/taxonomy.json";
import historyJson from "../../data/regimes/history.json";
import { combine, diff, lag, pctChange, Values, wealthIndex } from "./panel";
import { percentileRank, sd } from "./stats";

/** 1 -> "1st", 3 -> "3rd", 11 -> "11th", 22 -> "22nd". */
export function ordinal(n: number): string {
  const r100 = n % 100;
  if (r100 >= 11 && r100 <= 13) return `${n}th`;
  const r = n % 10;
  return `${n}${r === 1 ? "st" : r === 2 ? "nd" : r === 3 ? "rd" : "th"}`;
}

export const REGIME_MODEL_VERSION = "regime-rules-1.0";
export const TAXONOMY = taxonomyJson as unknown as {
  version: string;
  families: Record<string, string>;
  regimes: RegimeDefinition[];
};
export const HISTORY = historyJson as unknown as { eras: Era[]; events: HistoricalEvent[] };

export type RegimeDefinition = {
  id: string; name: string; family: string; parent: string | null; definition: string; indicators: string[]; examples: string[];
  entry: string; exit: string; frequency: string; detection: string; detectionMethod: string; confidenceMethod: string; references: string[];
};
export type Era = { id: string; start: string; end: string | null; label: string; source: "Artemis" | "MarketAnalytics360"; note: string };
export type HistoricalEvent = {
  id: string; name: string; start: string; end: string | null; geography: string[]; regimes: string[]; conditions: string; references: string[]; limitations: string;
};

export const regimeName = (id: string) => TAXONOMY.regimes.find((r) => r.id === id)?.name ?? (id === "unknown" ? "Unknown" : id);

export type Confidence = "clear" | "borderline" | "insufficient";
export type Input = { name: string; value: number | null; month: string | null; unit: string };
export type Call = {
  /** The month this call describes. */
  month?: string;
  dimension: "growth_inflation" | "monetary" | "credit" | "volatility" | "secular";
  regime: string; // a taxonomy id, 'neutral' (no regime in this family) or 'unknown'
  confidence: Confidence;
  inputs: Input[];
  thresholds: string;
  rationale: string;
};

export type Options = {
  /** Months over which growth and inflation momentum is measured. */
  horizon: number;
  /** Neutral band as a multiple of the historical standard deviation of momentum. */
  band: number;
  /** Months of publication delay applied to growth and inflation data. 0 = retrospective. */
  publicationLag: number;
  /** Minimum months of history before a band or percentile is trusted. */
  minHistory: number;
};
export const DEFAULT_OPTIONS: Options = { horizon: 6, band: 0.25, publicationLag: 0, minHistory: 60 };

/** Inputs for one economy on a monthly calendar. Any may be missing. */
export type RegimeInputs = {
  months: string[];
  growthYoy: Values; // % change on a year earlier of output (or a leading indicator)
  growthLabel: string;
  inflationYoy: Values; // % change on a year earlier of consumer prices
  inflationLabel: string;
  policyRate: Values; // % per year
  policyLabel: string;
  creditSpread?: Values; // percentage points (U.S. Baa–Aaa)
  creditGdpChange?: Values; // change in credit/GDP on a year earlier, points (BIS)
  volatility: Values; // annualized %, realized or implied
  volatilityLabel: string;
  stress?: Values; // ECB CISS, 0–1
  equityTotalReturn?: Values; // % per month, for secular and drawdown rules
  bondTotalReturn?: Values; // % per month
  cpiIndex?: Values;
  realOilYoy?: Values;
  industrialProduction?: Values; // level, for the depression rule
  recession?: Values; // 1/0, NBER (retrospective)
  geography: string;
};

const fmt = (x: number | null, d = 2) => (x === null || !Number.isFinite(x) ? "n/a" : x.toFixed(d));

/** Standard deviation of non-null values strictly before index i. */
function sdBefore(v: Values, i: number): { sd: number; n: number } {
  const xs = v.slice(0, i).filter((x): x is number => x !== null);
  return { sd: xs.length >= 2 ? sd(xs) : NaN, n: xs.length };
}

function pctBefore(v: Values, i: number, x: number): { p: number; n: number } {
  const xs = v.slice(0, i).filter((y): y is number => y !== null);
  return { p: xs.length ? percentileRank(xs, x) : NaN, n: xs.length };
}

export type Momenta = { growth: Values; inflation: Values; growthLevel: Values; inflationLevel: Values };

export function momenta(inp: RegimeInputs, o: Options): Momenta {
  const g = lag(inp.growthYoy, o.publicationLag);
  const p = lag(inp.inflationYoy, o.publicationLag);
  return { growth: diff(g, o.horizon), inflation: diff(p, o.horizon), growthLevel: g, inflationLevel: p };
}

/**
 * Growth-inflation quadrant with a neutral band and hysteresis: while either momentum is inside
 * its band the previous quadrant is kept and marked borderline, so small changes do not flip the
 * call. With no previous quadrant the call is 'unknown'.
 */
export function quadrantSeries(inp: RegimeInputs, o: Options = DEFAULT_OPTIONS): Call[] {
  const m = momenta(inp, o);
  const out: Call[] = [];
  let previous: string | null = null;
  for (let i = 0; i < inp.months.length; i++) {
    const g = m.growth[i];
    const p = m.inflation[i];
    const sg = sdBefore(m.growth, i);
    const sp = sdBefore(m.inflation, i);
    const inputs: Input[] = [
      { name: `${inp.growthLabel}, change in annual growth over ${o.horizon} months`, value: g, month: monthOfInput(inp.months, i, o.publicationLag), unit: "points" },
      { name: `${inp.inflationLabel}, change in annual inflation over ${o.horizon} months`, value: p, month: monthOfInput(inp.months, i, o.publicationLag), unit: "points" },
      { name: `${inp.growthLabel}, annual growth`, value: m.growthLevel[i], month: monthOfInput(inp.months, i, o.publicationLag), unit: "%" },
      { name: `${inp.inflationLabel}, annual inflation`, value: m.inflationLevel[i], month: monthOfInput(inp.months, i, o.publicationLag), unit: "%" }
    ];
    if (g === null || p === null || sg.n < o.minHistory || sp.n < o.minHistory) {
      out.push({
        dimension: "growth_inflation", regime: "unknown", confidence: "insufficient", inputs, thresholds: `needs ${o.minHistory} months of momentum history`,
        rationale: g === null || p === null ? "Growth or inflation data are missing for this month." : "Not enough history to set the neutral band."
      });
      continue;
    }
    const bg = o.band * sg.sd;
    const bp = o.band * sp.sd;
    const gDir = g > bg ? 1 : g < -bg ? -1 : 0;
    const pDir = p > bp ? 1 : p < -bp ? -1 : 0;
    const thresholds = `neutral bands ±${fmt(bg)} (growth) and ±${fmt(bp)} (inflation) points = ${o.band} × standard deviation of momentum before this month`;
    if (gDir === 0 || pDir === 0) {
      out.push({
        dimension: "growth_inflation", regime: previous ?? "unknown", confidence: previous ? "borderline" : "insufficient", inputs, thresholds,
        rationale: `${gDir === 0 ? "Growth" : "Inflation"} momentum is inside its neutral band${previous ? `, so the previous call (${regimeName(previous)}) is kept` : " and there is no earlier call to keep"}.`
      });
      continue;
    }
    const regime = gDir > 0 ? (pDir < 0 ? "goldilocks" : "reflation") : pDir > 0 ? "stagflation" : "disinflationary_slowdown";
    const near = Math.abs(g) < 2 * bg || Math.abs(p) < 2 * bp;
    previous = regime;
    out.push({
      dimension: "growth_inflation", regime, confidence: near ? "borderline" : "clear", inputs, thresholds,
      rationale: `Growth is ${gDir > 0 ? "accelerating" : "decelerating"} (${fmt(g)} points) and inflation is ${pDir > 0 ? "accelerating" : "decelerating"} (${fmt(p)} points)${near ? "; one move is within two band-widths, so the call is borderline" : ""}.`
    });
  }
  return out;
}

function monthOfInput(months: string[], i: number, lagMonths: number) {
  return i - lagMonths >= 0 ? months[i - lagMonths] : null;
}

export const MONETARY_BAND = 0.5;

export function monetarySeries(inp: RegimeInputs): Call[] {
  const ch = diff(inp.policyRate, 12);
  return inp.months.map((month, i) => {
    const r = inp.policyRate[i];
    const c = ch[i];
    const infl = inp.inflationYoy[i];
    const inputs: Input[] = [
      { name: inp.policyLabel, value: r, month: r === null ? null : month, unit: "% per year" },
      { name: "Change on a year earlier", value: c, month: c === null ? null : month, unit: "points" },
      { name: "Real policy rate (rate minus annual inflation)", value: r !== null && infl !== null ? r - infl : null, month, unit: "points" }
    ];
    const thresholds = `±${MONETARY_BAND} points over 12 months`;
    if (c === null) return { dimension: "monetary" as const, regime: "unknown", confidence: "insufficient" as const, inputs, thresholds, rationale: "Policy rate history is missing." };
    const regime = c >= MONETARY_BAND ? "monetary_tightening" : c <= -MONETARY_BAND ? "monetary_easing" : "neutral";
    return {
      dimension: "monetary" as const, regime, confidence: Math.abs(Math.abs(c) - MONETARY_BAND) < 0.25 ? ("borderline" as const) : ("clear" as const), inputs, thresholds,
      rationale: regime === "neutral" ? `The rate moved ${fmt(c)} points in a year, inside the band: on hold.` : `The rate is ${fmt(Math.abs(c))} points ${c > 0 ? "higher" : "lower"} than a year earlier.`
    };
  });
}

export function creditSeries(inp: RegimeInputs, o: Options = DEFAULT_OPTIONS): Call[] {
  if (inp.creditSpread) {
    const s = inp.creditSpread;
    const ch = diff(s, 12);
    return inp.months.map((month, i) => {
      const x = s[i];
      const c = ch[i];
      const pr = x === null ? { p: NaN, n: 0 } : pctBefore(s, i, x);
      const inputs: Input[] = [
        { name: "Baa minus Aaa corporate yield spread", value: x, month: x === null ? null : month, unit: "points" },
        { name: "Change on a year earlier", value: c, month: c === null ? null : month, unit: "points" },
        { name: "Percentile of the spread in its history before this month", value: Number.isFinite(pr.p) ? pr.p * 100 : null, month, unit: "%" }
      ];
      const thresholds = "contraction: spread 0.25 points wider than a year earlier or above its 80th percentile; expansion: 0.25 points narrower and below its median";
      if (x === null || c === null || pr.n < o.minHistory) return { dimension: "credit" as const, regime: "unknown", confidence: "insufficient" as const, inputs, thresholds, rationale: "Spread history is missing or too short." };
      const regime = c >= 0.25 || pr.p >= 0.8 ? "credit_contraction" : c <= -0.25 && pr.p < 0.5 ? "credit_expansion" : "neutral";
      return {
        dimension: "credit" as const, regime, confidence: "clear" as const, inputs, thresholds,
        rationale: `The spread is ${fmt(x)} points (${ordinal(Math.round(pr.p * 100))} percentile), ${c >= 0 ? "up" : "down"} ${fmt(Math.abs(c))} on a year earlier. This is a price measure of credit conditions, not a measure of credit quantity.`
      };
    });
  }
  const g = inp.creditGdpChange;
  return inp.months.map((month, i) => {
    const c = g ? g[i] : null;
    const inputs: Input[] = [{ name: "Private credit to GDP, change on a year earlier", value: c, month: c === null ? null : month, unit: "points of GDP" }];
    const thresholds = "±3 points of GDP over a year";
    if (c === null) return { dimension: "credit" as const, regime: "unknown", confidence: "insufficient" as const, inputs, thresholds, rationale: "Credit data are missing for this period." };
    const regime = c >= 3 ? "credit_expansion" : c <= -3 ? "credit_contraction" : "neutral";
    return { dimension: "credit" as const, regime, confidence: Math.abs(Math.abs(c) - 3) < 1 ? ("borderline" as const) : ("clear" as const), inputs, thresholds, rationale: `Credit to GDP moved ${fmt(c, 1)} points in a year.` };
  });
}

/** Volatility percentile against its own history before each month, with hysteresis. */
export function volatilitySeries(inp: RegimeInputs, o: Options = DEFAULT_OPTIONS): Call[] {
  let state = "neutral";
  return inp.months.map((month, i) => {
    const v = inp.volatility[i];
    const pr = v === null ? { p: NaN, n: 0 } : pctBefore(inp.volatility, i, v);
    const inputs: Input[] = [
      { name: inp.volatilityLabel, value: v, month: v === null ? null : month, unit: "% a year" },
      { name: "Percentile in its history before this month", value: Number.isFinite(pr.p) ? pr.p * 100 : null, month, unit: "%" }
    ];
    const thresholds = "compression: enter below the 25th percentile, leave above the 40th; expansion: enter above the 75th, leave below the 60th";
    if (v === null || pr.n < o.minHistory) {
      state = "neutral";
      return { dimension: "volatility" as const, regime: "unknown", confidence: "insufficient" as const, inputs, thresholds, rationale: "Volatility history is missing or too short." };
    }
    if (state === "volatility_compression" ? pr.p > 0.4 : state === "volatility_expansion" ? pr.p < 0.6 : true) state = "neutral";
    if (pr.p < 0.25) state = "volatility_compression";
    if (pr.p > 0.75) state = "volatility_expansion";
    return {
      dimension: "volatility" as const, regime: state, confidence: "clear" as const, inputs, thresholds,
      rationale: `Volatility of ${fmt(v, 1)}% is at the ${ordinal(Math.round(pr.p * 100))} percentile of its history.`
    };
  });
}

function annualized(returnsPct: number[]): number {
  const g = returnsPct.reduce((a, r) => a * (1 + r / 100), 1);
  return (Math.pow(g, 12 / returnsPct.length) - 1) * 100;
}

export const SECULAR_WINDOW = 120;

/**
 * Secular (Hawk and Serpent) call from trailing 10-year outcomes: real equity return, average
 * inflation, real bond return and the worst real equity drawdown inside the window.
 */
export function secularSeries(inp: RegimeInputs): Call[] {
  const eq = inp.equityTotalReturn;
  const cpi = inp.cpiIndex;
  return inp.months.map((month, i) => {
    const thresholds = "Serpent: real equity > 5%/yr and inflation < 4%/yr. Hawk (inflationary): inflation > 5%/yr, or > 4% with negative real bonds. Hawk (deflationary): inflation < 1%/yr and real equity < 0, or a real equity drawdown beyond 50%.";
    const start = i - SECULAR_WINDOW + 1;
    const base = { dimension: "secular" as const, thresholds };
    if (!eq || !cpi || start < 1) return { ...base, regime: "unknown", confidence: "insufficient" as const, inputs: [], rationale: "Ten years of equity and price data are needed." };
    const e = eq.slice(start, i + 1);
    const c0 = cpi[start - 1];
    const c1 = cpi[i];
    if (e.some((x) => x === null) || c0 === null || c1 === null) return { ...base, regime: "unknown", confidence: "insufficient" as const, inputs: [], rationale: "Ten years of equity and price data are needed." };
    const infl = (Math.pow(c1 / c0, 12 / SECULAR_WINDOW) - 1) * 100;
    const nominal = annualized(e as number[]);
    const realEq = ((1 + nominal / 100) / (1 + infl / 100) - 1) * 100;
    const b = inp.bondTotalReturn?.slice(start, i + 1);
    const realBond = b && b.every((x) => x !== null) ? ((1 + annualized(b as number[]) / 100) / (1 + infl / 100) - 1) * 100 : null;
    // worst real drawdown inside the window (months without a price level are skipped, not filled)
    const level = realLevel(eq.slice(start - 1, i + 1).map((x, k) => (k === 0 ? 0 : x)), cpi.slice(start - 1, i + 1));
    let peak = -Infinity;
    let dd = 0;
    for (const v of level) {
      if (v === null) continue;
      peak = Math.max(peak, v);
      dd = Math.min(dd, v / peak - 1);
    }
    const inputs: Input[] = [
      { name: "Real equity return, trailing 10 years", value: realEq, month, unit: "% a year" },
      { name: "Average inflation, trailing 10 years", value: infl, month, unit: "% a year" },
      { name: "Real 10-year Treasury return, trailing 10 years", value: realBond, month: realBond === null ? null : month, unit: "% a year" },
      { name: "Worst real equity drawdown inside the window", value: dd * 100, month, unit: "%" }
    ];
    let regime = "secular_transition";
    let why = "No secular rule is met: the window is mixed.";
    // Inflation is checked first: a deep real drawdown during high inflation (the 1970s) is an
    // inflationary disruption, not a deflationary one.
    if (infl > 5 || (infl > 4 && realBond !== null && realBond < 0)) {
      regime = "hawk_inflationary";
      why = `Inflation averaged ${fmt(infl, 1)}% a year${realBond !== null ? ` and real bonds returned ${fmt(realBond, 1)}% a year` : ""}.`;
    } else if ((infl < 1 && realEq < 0) || dd < -0.5) {
      regime = "hawk_deflationary";
      why = dd < -0.5 ? `Real equities fell ${fmt(-dd * 100, 0)}% from peak inside the window while inflation averaged ${fmt(infl, 1)}%.` : "Prices barely rose while real equity returns were negative.";
    } else if (realEq > 5 && infl < 4) {
      regime = "secular_expansion";
      why = `Real equities returned ${fmt(realEq, 1)}% a year with inflation at ${fmt(infl, 1)}%.`;
    }
    const near = Math.abs(infl - 4) < 0.5 || Math.abs(infl - 5) < 0.5 || Math.abs(realEq - 5) < 1;
    return { ...base, regime, confidence: near ? ("borderline" as const) : ("clear" as const), inputs, rationale: why };
  });
}

/**
 * Real wealth level: the nominal wealth index (which has no gaps while returns exist) divided by
 * the price level. A month without a published price level is null; it does not break the chain.
 */
export function realLevel(returnsPct: Values, cpi: Values): Values {
  const w = wealthIndex(returnsPct);
  return w.map((x, i) => (x !== null && cpi[i] !== null ? x / (cpi[i] as number) : null));
}

/** Other regimes detected by simple rules, month by month (taxonomy ids). */
export function flagSeries(inp: RegimeInputs, o: Options = DEFAULT_OPTIONS): string[][] {
  const n = inp.months.length;
  const out: string[][] = Array.from({ length: n }, () => []);
  const infl = lag(inp.inflationYoy, o.publicationLag);
  const growth = lag(inp.growthYoy, o.publicationLag);
  const realRate = combine(inp.policyRate, infl, (r, p) => r - p);
  const spreadPct = inp.creditSpread?.map((x, i) => (x === null ? null : pctBefore(inp.creditSpread!, i, x).p));
  const spread6 = inp.creditSpread ? diff(inp.creditSpread, 6) : null;
  const realEquity = inp.equityTotalReturn && inp.cpiIndex ? realLevel(inp.equityTotalReturn, inp.cpiIndex) : null;
  let peak = 0;
  let collapse = false;
  let bubble = false;
  let depression = false;
  let oil = false;
  const ip = inp.industrialProduction ? lag(inp.industrialProduction, o.publicationLag) : null;
  for (let i = 0; i < n; i++) {
    const f = out[i];
    if (inp.recession?.[i] === 1) f.push("recession");
    if (infl[i] !== null && infl.slice(Math.max(0, i - 11), i + 1).length === 12 && infl.slice(i - 11, i + 1).every((x) => x !== null && x > 5)) f.push("persistent_high_inflation");
    if (infl[i] !== null && (infl[i] as number) > 500) f.push("hyperinflation");
    if (realRate[i] !== null && (realRate[i] as number) < -2 && (infl[i] as number) > 3) f.push("financial_repression");
    if (growth[i] !== null && infl[i] !== null && (infl[i] as number) > 4) {
      const prior = growth.slice(0, i).filter((x): x is number => x !== null).sort((a, b) => a - b);
      if (prior.length >= o.minHistory && (growth[i] as number) > prior[Math.floor(prior.length / 2)]) f.push("inflationary_expansion");
    }
    if (infl[i] !== null && (infl[i] as number) < 0 && growth[i] !== null && (growth[i] as number) < 0 && spreadPct?.[i] != null && (spreadPct[i] as number) >= 0.8) f.push("debt_deflation");
    if ((spread6?.[i] ?? 0) >= 1.5 || (inp.stress?.[i] ?? 0) > 0.4) f.push("liquidity_crisis");
    if (ip && ip[i] !== null) {
      const prior = ip.slice(Math.max(0, i - 60), i + 1).filter((x): x is number => x !== null);
      const dd = (ip[i] as number) / Math.max(...prior) - 1;
      if (dd < -0.25) depression = true;
      else if (dd > -0.1) depression = false;
      if (depression) f.push("depression");
    }
    if (realEquity && realEquity[i] !== null) {
      peak = Math.max(peak, realEquity[i] as number);
      const dd = (realEquity[i] as number) / peak - 1;
      if (dd < -0.4) collapse = true;
      else if (dd > -0.2) collapse = false;
      if (collapse) f.push("bubble_collapse");
      if (i >= 60 && realEquity[i - 60] !== null && realEquity[i - 60] !== undefined) {
        const cagr = (Math.pow((realEquity[i] as number) / (realEquity[i - 60] as number), 1 / 5) - 1) * 100;
        if (cagr > 18) bubble = true;
        else if (cagr < 12) bubble = false;
        if (bubble) f.push("speculative_bubble");
      }
    }
    const ro = inp.realOilYoy?.[i];
    if (ro != null) {
      if (ro >= 50) oil = true;
      else if (ro < 20) oil = false;
      if (oil) f.push("commodity_supply_shock");
    }
  }
  return out;
}

/** Event-labelled regimes active in a month for a geography (or for 'World'). */
export function eventRegimes(month: string, geography: string): { regime: string; event: string }[] {
  return HISTORY.events.flatMap((e) =>
    e.start <= month && (e.end === null || month <= e.end) && (e.geography.includes(geography) || e.geography.includes("World"))
      ? e.regimes.map((r) => ({ regime: r, event: e.id }))
      : []
  );
}

export type MonthRegimes = {
  month: string;
  quadrant: string;
  quadrantConfidence: Confidence;
  monetary: string;
  credit: string;
  volatility: string;
  secular: string;
  flags: string[];
};

export type Classification = {
  model: string;
  options: Options;
  geography: string;
  history: MonthRegimes[];
  latest: { month: string; calls: Call[]; flags: string[]; events: { regime: string; event: string }[] } | null;
};

/** Classify every month. `latest` carries the full explanation for the last month with a quadrant call. */
export function classify(inp: RegimeInputs, o: Options = DEFAULT_OPTIONS): Classification {
  const q = quadrantSeries(inp, o);
  const mo = monetarySeries(inp);
  const cr = creditSeries(inp, o);
  const vo = volatilitySeries(inp, o);
  const se = secularSeries(inp);
  const fl = flagSeries(inp, o);
  const history: MonthRegimes[] = inp.months.map((month, i) => ({
    month, quadrant: q[i].regime, quadrantConfidence: q[i].confidence, monetary: mo[i].regime, credit: cr[i].regime, volatility: vo[i].regime, secular: se[i].regime, flags: fl[i]
  }));
  // Sources end in different months, so the latest call of each dimension is the last month in
  // which that dimension could be classified.
  const lastKnown = (calls: Call[]) => {
    for (let i = calls.length - 1; i >= 0; i--) if (calls[i].regime !== "unknown") return i;
    return calls.length - 1;
  };
  const series = [q, mo, cr, vo, se];
  const idx = series.map(lastKnown);
  if (!inp.months.length) return { model: REGIME_MODEL_VERSION, options: o, geography: inp.geography, history, latest: null };
  const last = Math.max(...idx);
  return {
    model: REGIME_MODEL_VERSION, options: o, geography: inp.geography, history,
    latest: {
      month: inp.months[last],
      calls: series.map((c, k) => ({ ...c[idx[k]], month: inp.months[idx[k]] })),
      flags: fl[idx[0]] ?? [],
      events: eventRegimes(inp.months[last], inp.geography)
    }
  };
}

/** Share of months the quadrant call changes, a stability check for the neutral band. */
export function switchRate(calls: string[]): number {
  const known = calls.filter((c) => c !== "unknown");
  if (known.length < 2) return NaN;
  let s = 0;
  for (let i = 1; i < known.length; i++) if (known[i] !== known[i - 1]) s++;
  return s / (known.length - 1);
}
