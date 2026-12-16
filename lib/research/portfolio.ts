/**
 * Portfolio backtesting. Monthly, deterministic, with explicit rebalancing, transaction costs,
 * leverage and financing. Dynamic weighting rules (risk parity, minimum variance, maximum
 * diversification) use only returns observed before each rebalancing date.
 */
import { Values } from "./panel";
import { mean, quantile, sd } from "./stats";

export const PORTFOLIO_MODEL_VERSION = "backtest-1.0";

export type Rebalance = "monthly" | "quarterly" | "annual" | "none";
export type WeightRule = "fixed" | "equal" | "inverse_vol" | "min_variance" | "max_diversification" | "regime_tilt";

export type PortfolioSpec = {
  id: string;
  label: string;
  kind: "published-reference" | "reconstruction" | "benchmark" | "user" | "experimental";
  rule: WeightRule;
  /** Capital weights in percent; for dynamic rules, the sleeves to include (values ignored). */
  weights: Record<string, number>;
  rebalance: Rebalance;
  /** Constant gross exposure as a multiple of capital (1 = unleveraged). */
  leverage: number;
  /** Target annual volatility in %; leverage then varies month to month, capped at maxLeverage. */
  volTarget?: number;
  maxLeverage?: number;
  /** Tilts in percentage points by lagged growth-inflation regime (regime_tilt rule only). */
  tilts?: Record<string, Record<string, number>>;
};

export type CostSpec = {
  /** Cost per unit of turnover, in basis points. */
  tradingBps: number;
  /** Borrowing cost above the bill rate on leveraged exposure, basis points a year. */
  financingSpreadBps: number;
};
export const DEFAULT_COSTS: CostSpec = { tradingBps: 10, financingSpreadBps: 50 };

export type BacktestInput = {
  months: string[];
  sleeves: Record<string, Values>; // % per month
  rf: Values; // % per month
  cpi: Values; // index level
  /** Lagged growth-inflation regime per month, for regime tilts. */
  regimes?: string[];
};

export type Metrics = {
  months: number;
  start: string;
  end: string;
  cagr: number;
  realCagr: number | null;
  volatility: number;
  sharpe: number;
  sortino: number;
  maxDrawdown: number;
  realMaxDrawdown: number | null;
  expectedShortfall5: number; // average of the worst 5% of months, %
  worst12m: number;
  longestUnderwaterMonths: number;
  recoveryMonthsFromMaxDrawdown: number | null; // null = not recovered by the end
  positiveMonths: number; // share
  averageLeverage: number;
  averageTurnover: number; // per year
};

export type BacktestResult = {
  spec: PortfolioSpec;
  costs: CostSpec;
  months: string[];
  returns: number[];
  wealth: number[];
  realWealth: (number | null)[];
  drawdown: number[];
  leverage: number[];
  weights: Record<string, number>[]; // at each month start, after rebalancing, % of capital
  metrics: Metrics;
  contributions: { sleeve: string; averageWeight: number; returnContribution: number; riskContribution: number }[];
};

function covariance(rows: number[][]): number[][] {
  const k = rows[0].length;
  const m = Array.from({ length: k }, (_, j) => mean(rows.map((r) => r[j])));
  return Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => rows.reduce((a, r) => a + (r[i] - m[i]) * (r[j] - m[j]), 0) / (rows.length - 1))
  );
}

/** Euclidean projection onto the probability simplex. */
function projectSimplex(v: number[]): number[] {
  const u = [...v].sort((a, b) => b - a);
  let css = 0;
  let theta = 0;
  for (let i = 0; i < u.length; i++) {
    css += u[i];
    const t = (css - 1) / (i + 1);
    if (u[i] - t > 0) theta = t;
  }
  return v.map((x) => Math.max(x - theta, 0));
}

/** Long-only minimum variance by projected gradient descent. */
export function minVarianceWeights(cov: number[][]): number[] {
  const k = cov.length;
  let w = Array(k).fill(1 / k);
  const scale = Math.max(...cov.map((r, i) => r[i])) || 1;
  for (let it = 0; it < 500; it++) {
    const g = cov.map((r) => r.reduce((a, c, j) => a + c * w[j], 0) * 2);
    w = projectSimplex(w.map((x, i) => x - (0.1 / scale) * g[i]));
  }
  return w;
}

/** Long-only maximum diversification ratio (weighted average volatility over portfolio volatility). */
export function maxDiversificationWeights(cov: number[][]): number[] {
  const k = cov.length;
  const vol = cov.map((r, i) => Math.sqrt(r[i]));
  let w = Array(k).fill(1 / k);
  const ratio = (x: number[]) => x.reduce((a, v, i) => a + v * vol[i], 0) / Math.sqrt(x.reduce((a, v, i) => a + v * cov[i].reduce((b, c, j) => b + c * x[j], 0), 0));
  for (let it = 0; it < 400; it++) {
    const base = ratio(w);
    const g = w.map((_, i) => {
      const e = [...w];
      e[i] += 1e-4;
      return (ratio(e) - base) / 1e-4;
    });
    const step = 0.02;
    const next = projectSimplex(w.map((x, i) => x + step * g[i] / (Math.max(...g.map(Math.abs)) || 1)));
    if (ratio(next) <= base) break;
    w = next;
  }
  return w;
}

export function inverseVolWeights(cov: number[][]): number[] {
  const inv = cov.map((r, i) => 1 / Math.sqrt(r[i]));
  const s = inv.reduce((a, b) => a + b, 0);
  return inv.map((x) => x / s);
}

const LOOKBACK = 60;

function targetWeights(spec: PortfolioSpec, input: BacktestInput, i: number, sleeves: string[]): Record<string, number> | null {
  if (spec.rule === "fixed" || spec.rule === "regime_tilt") {
    const w = { ...spec.weights };
    if (spec.rule === "regime_tilt") {
      const regime = input.regimes?.[i];
      for (const [s, d] of Object.entries((regime && spec.tilts?.[regime]) || {})) w[s] = Math.max(0, (w[s] ?? 0) + d);
      const total = Object.values(w).reduce((a, b) => a + b, 0);
      for (const s of Object.keys(w)) w[s] = (w[s] / total) * 100;
    }
    return w;
  }
  if (spec.rule === "equal") return Object.fromEntries(sleeves.map((s) => [s, 100 / sleeves.length]));
  if (i < LOOKBACK) return null;
  const rows: number[][] = [];
  for (let t = i - LOOKBACK; t < i; t++) {
    const r = sleeves.map((s) => input.sleeves[s][t]);
    if (r.some((x) => x === null)) return null;
    rows.push(r as number[]);
  }
  const cov = covariance(rows);
  const w = spec.rule === "inverse_vol" ? inverseVolWeights(cov) : spec.rule === "min_variance" ? minVarianceWeights(cov) : maxDiversificationWeights(cov);
  return Object.fromEntries(sleeves.map((s, j) => [s, w[j] * 100]));
}

const isRebalanceMonth = (month: string, r: Rebalance, first: boolean) =>
  first || r === "monthly" || (r === "quarterly" && ["01", "04", "07", "10"].includes(month.slice(5))) || (r === "annual" && month.endsWith("-01"));

/** The months in which every sleeve used by the spec has a return (and rf and cpi exist). */
export function commonWindow(spec: PortfolioSpec, input: BacktestInput): [number, number] | null {
  const sleeves = Object.keys(spec.weights);
  const ok = input.months.map((_, i) => input.rf[i] !== null && sleeves.every((s) => input.sleeves[s]?.[i] != null));
  const first = ok.indexOf(true);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < ok.length && ok[last + 1]) last++;
  return [first, last];
}

export function backtest(spec: PortfolioSpec, input: BacktestInput, costs: CostSpec = DEFAULT_COSTS, window?: [number, number]): BacktestResult | null {
  const sleeves = Object.keys(spec.weights).filter((s) => spec.rule !== "fixed" || spec.weights[s] !== 0);
  for (const s of sleeves) if (!input.sleeves[s]) throw new Error(`Unknown sleeve ${s}`);
  const win = window ?? commonWindow(spec, input);
  if (!win) return null;
  let [from] = win;
  const [, to] = win;
  // dynamic rules need a lookback before the first rebalance
  if (!["fixed", "equal", "regime_tilt"].includes(spec.rule)) from = Math.max(from, LOOKBACK + from);
  if (to - from < 12) return null;

  const months: string[] = [];
  const returns: number[] = [];
  const leverage: number[] = [];
  const weightsLog: Record<string, number>[] = [];
  let held: Record<string, number> | null = null; // fractions of capital, drifting
  let target: Record<string, number> | null = null;
  let turnoverTotal = 0;
  const unlevered: number[] = [];
  for (let i = from; i <= to; i++) {
    const month = input.months[i];
    let turnover = 0;
    if (!held || isRebalanceMonth(month, spec.rebalance, held === null)) {
      const tw = targetWeights(spec, input, i, sleeves);
      if (tw) target = Object.fromEntries(sleeves.map((s) => [s, (tw[s] ?? 0) / 100]));
      if (target) {
        turnover = sleeves.reduce((a, s) => a + Math.abs((target as Record<string, number>)[s] - (held?.[s] ?? 0)), 0);
        if (!held) turnover = 0; // initial purchase is not charged
        held = { ...target };
      }
    }
    if (!held) continue;
    const rf = (input.rf[i] as number) / 100;
    const gross = sleeves.reduce((a, s) => a + held![s] * ((input.sleeves[s][i] as number) / 100), 0);
    const invested = sleeves.reduce((a, s) => a + held![s], 0);
    // capital not allocated to sleeves earns the bill rate
    const base = gross + (1 - invested) * rf;
    let L = spec.leverage;
    if (spec.volTarget) {
      const past = unlevered.slice(-36);
      L = past.length >= 24 ? Math.min(spec.maxLeverage ?? 2, spec.volTarget / (sd(past.map((x) => x * 100)) * Math.sqrt(12))) : 1;
    }
    const financing = (L - 1) * (rf + costs.financingSpreadBps / 10000 / 12);
    const cost = (turnover * L * costs.tradingBps) / 10000;
    const r = L * base - financing - cost;
    unlevered.push(base);
    turnoverTotal += turnover * L;
    months.push(month);
    returns.push(r * 100);
    leverage.push(L);
    weightsLog.push(Object.fromEntries(sleeves.map((s) => [s, held![s] * 100])));
    // drift
    const after = Object.fromEntries(sleeves.map((s) => [s, held![s] * (1 + (input.sleeves[s][i] as number) / 100)]));
    const total = sleeves.reduce((a, s) => a + after[s], 0) + (1 - invested) * (1 + rf);
    held = Object.fromEntries(sleeves.map((s) => [s, after[s] / total]));
  }
  if (returns.length < 12) return null;
  const startIdx = input.months.indexOf(months[0]);
  const wealth: number[] = [];
  const realWealth: (number | null)[] = [];
  let w = 1;
  const cpi0 = startIdx > 0 ? input.cpi[startIdx - 1] : null;
  returns.forEach((r, k) => {
    w *= 1 + r / 100;
    wealth.push(w);
    const c = input.cpi[startIdx + k];
    realWealth.push(cpi0 !== null && c !== null ? w / (c / cpi0) : null);
  });
  const drawdown = drawdowns(wealth);
  const rfs = months.map((_, k) => (input.rf[startIdx + k] as number));
  const metrics = computeMetrics(months, returns, rfs, realWealth, leverage, turnoverTotal);
  // contributions over the whole period
  const avgW = Object.fromEntries(sleeves.map((s) => [s, mean(weightsLog.map((x) => x[s]))]));
  const rows = months.map((_, k) => sleeves.map((s) => input.sleeves[s][startIdx + k] as number));
  const cov = rows.length > 2 ? covariance(rows) : sleeves.map(() => sleeves.map(() => 0));
  const wv = sleeves.map((s) => avgW[s] / 100);
  const pv = wv.reduce((a, x, i) => a + x * cov[i].reduce((b, c, j) => b + c * wv[j], 0), 0);
  const contributions = sleeves.map((s, i) => ({
    sleeve: s, averageWeight: avgW[s],
    returnContribution: mean(rows.map((r) => r[i])) * 12 * wv[i],
    riskContribution: pv > 0 ? (wv[i] * cov[i].reduce((b, c, j) => b + c * wv[j], 0)) / pv : NaN
  }));
  return { spec, costs, months, returns, wealth, realWealth, drawdown, leverage, weights: weightsLog, metrics, contributions };
}

export function drawdowns(wealth: number[]): number[] {
  let peak = -Infinity;
  return wealth.map((w) => {
    peak = Math.max(peak, w);
    return (w / peak - 1) * 100;
  });
}

export function computeMetrics(months: string[], returns: number[], rf: number[], realWealth: (number | null)[], leverage: number[], turnoverTotal: number): Metrics {
  const n = returns.length;
  const wealth = returns.reduce((a, r) => a * (1 + r / 100), 1);
  const cagr = (Math.pow(wealth, 12 / n) - 1) * 100;
  // Real figures use the last month with a published price level; a month without one is skipped, not filled.
  let li = n - 1;
  while (li >= 0 && realWealth[li] == null) li--;
  const realCagr = li >= 12 ? (Math.pow(realWealth[li] as number, 12 / (li + 1)) - 1) * 100 : null;
  const vol = sd(returns) * Math.sqrt(12);
  const excess = returns.map((r, i) => r - rf[i]);
  const downside = Math.sqrt(excess.reduce((a, x) => a + Math.min(x, 0) ** 2, 0) / n) * Math.sqrt(12);
  const w: number[] = [];
  returns.reduce((a, r) => {
    const v = a * (1 + r / 100);
    w.push(v);
    return v;
  }, 1);
  const dd = drawdowns(w);
  const maxDd = Math.min(...dd);
  const trough = dd.indexOf(maxDd);
  const recovered = dd.findIndex((d, i) => i > trough && d >= -1e-9);
  let peakIdx = trough;
  while (peakIdx > 0 && dd[peakIdx - 1] < 0) peakIdx--;
  let longest = 0;
  let cur = 0;
  for (const d of dd) {
    cur = d < -1e-9 ? cur + 1 : 0;
    longest = Math.max(longest, cur);
  }
  const known = realWealth.filter((x): x is number => x !== null);
  const realDd = known.length >= 12 ? Math.min(...drawdowns(known)) : null;
  const sorted = [...returns].sort((a, b) => a - b);
  const tail = sorted.slice(0, Math.max(1, Math.floor(n * 0.05)));
  let worst12 = Infinity;
  for (let i = 12; i <= n; i++) worst12 = Math.min(worst12, (w[i - 1] / (i > 12 ? w[i - 13] : 1) - 1) * 100);
  return {
    months: n, start: months[0], end: months[n - 1], cagr, realCagr, volatility: vol,
    sharpe: vol > 0 ? (mean(excess) * 12) / vol : NaN, sortino: downside > 0 ? (mean(excess) * 12) / downside : NaN,
    maxDrawdown: maxDd, realMaxDrawdown: realDd, expectedShortfall5: mean(tail), worst12m: worst12,
    longestUnderwaterMonths: longest, recoveryMonthsFromMaxDrawdown: recovered < 0 ? null : recovered - peakIdx,
    positiveMonths: returns.filter((r) => r > 0).length / n, averageLeverage: mean(leverage), averageTurnover: (turnoverTotal / n) * 12
  };
}

/**
 * Marginal sleeve contribution (our own metric, not Artemis's CWARP): how the portfolio's
 * metrics change when one sleeve is removed and the others are scaled up proportionally.
 * Positive numbers mean the sleeve improved that metric.
 */
export function marginalContributions(spec: PortfolioSpec, input: BacktestInput, costs: CostSpec, base: BacktestResult) {
  const window: [number, number] = [input.months.indexOf(base.months[0]), input.months.indexOf(base.months[base.months.length - 1])];
  return Object.keys(spec.weights).filter((s) => spec.weights[s] > 0).map((s) => {
    const rest = Object.fromEntries(Object.entries(spec.weights).filter(([k]) => k !== s));
    const total = Object.values(rest).reduce((a, b) => a + b, 0);
    if (total <= 0) return null;
    const without = backtest({ ...spec, rule: spec.rule === "regime_tilt" ? "regime_tilt" : "fixed", weights: Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, (v / total) * 100])) }, input, costs, window);
    if (!without) return null;
    const a = base.metrics;
    const b = without.metrics;
    return {
      sleeve: s,
      cagr: a.cagr - b.cagr,
      realCagr: a.realCagr !== null && b.realCagr !== null ? a.realCagr - b.realCagr : null,
      volatility: b.volatility - a.volatility,
      maxDrawdown: a.maxDrawdown - b.maxDrawdown,
      expectedShortfall5: a.expectedShortfall5 - b.expectedShortfall5,
      worst12m: a.worst12m - b.worst12m,
      sharpe: a.sharpe - b.sharpe
    };
  }).filter((x): x is NonNullable<typeof x> => x !== null);
}

/** Conditional behaviour: average monthly return of each series by regime. */
export function returnsByRegime(regimes: string[], series: Record<string, Values>, window: [number, number]) {
  const states = [...new Set(regimes.slice(window[0], window[1] + 1))].filter((s) => s !== "unknown");
  return states.map((state) => {
    const idx = regimes.map((r, i) => (r === state && i >= window[0] && i <= window[1] ? i : -1)).filter((i) => i >= 0);
    return {
      regime: state, months: idx.length,
      annualized: Object.fromEntries(Object.entries(series).map(([k, v]) => {
        const xs = idx.map((i) => v[i]).filter((x): x is number => x !== null);
        return [k, xs.length >= 12 ? (Math.pow(xs.reduce((a, r) => a * (1 + r / 100), 1), 12 / xs.length) - 1) * 100 : null];
      }))
    };
  });
}

/** Rolling correlation between two return series over `n` months. */
export function rollingCorrelation(a: Values, b: Values, n: number): Values {
  return a.map((_, i) => {
    if (i < n - 1) return null;
    const pa = a.slice(i - n + 1, i + 1);
    const pb = b.slice(i - n + 1, i + 1);
    if (pa.some((x) => x === null) || pb.some((x) => x === null)) return null;
    const xa = pa as number[];
    const xb = pb as number[];
    const ma = mean(xa);
    const mb = mean(xb);
    const c = xa.reduce((s, x, k) => s + (x - ma) * (xb[k] - mb), 0);
    const d = Math.sqrt(xa.reduce((s, x) => s + (x - ma) ** 2, 0) * xb.reduce((s, x) => s + (x - mb) ** 2, 0));
    return d > 0 ? c / d : null;
  });
}

export { quantile };
