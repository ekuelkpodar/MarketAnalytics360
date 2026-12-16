/**
 * Long-horizon resilience simulator. Draws synthetic monthly paths from history and runs a fixed-
 * weight portfolio through them, with inflation, withdrawals, contributions and costs.
 *
 * Methods:
 * - block: stationary block bootstrap (Politis and Romano, 1994). Keeps the joint behaviour of
 *   sleeves, inflation and bill rates within blocks.
 * - regime: a Markov chain over growth-inflation regimes using the historical transition
 *   frequencies; each month is drawn from the months of history in the simulated regime.
 * - student_t: each sleeve's monthly return drawn from a fat-tailed Student-t with 4 degrees of
 *   freedom fitted to its history, correlated through a Cholesky factor; inflation and bills drawn
 *   jointly by bootstrap. Simpler, and its correlation structure is fixed.
 *
 * Results are statements about the model, not forecasts. Three alternative block lengths are run
 * so the sensitivity to that choice is visible.
 */
import { mean, quantile, rng, sd } from "./stats";

export const SIM_MODEL_VERSION = "simulate-1.0";
export const SIM_LIMITS = { maxPaths: 2000, maxYears: 100, maxPathMonths: 1_200_000 };

export type SimMethod = "block" | "regime" | "student_t";

export type SimInput = {
  /** Joint monthly history, one row per month: sleeve returns (%), inflation (%), bill (%). */
  rows: { sleeves: Record<string, number>; inflation: number; bill: number; regime?: string }[];
};

export type SimConfig = {
  weights: Record<string, number>; // % of capital
  years: number;
  paths: number;
  method: SimMethod;
  blockMonths: number;
  seed: number;
  /** Real withdrawal each year, as % of starting capital, taken monthly. */
  withdrawalPct: number;
  /** Real contribution each year, as % of starting capital, added monthly. */
  contributionPct: number;
  costBps: number; // annual cost drag, basis points
};

export type SimSummary = {
  method: SimMethod;
  blockMonths: number;
  terminalReal: { p5: number; p25: number; p50: number; p75: number; p95: number };
  realCagrMedian: number;
  depletionProbability: number;
  maxDrawdown: { p50: number; p95: number }; // worst-case tail of drawdowns (p95 = deeper)
  longestUnderwaterYears: { p50: number; p95: number };
  expectedShortfallTerminal: number; // mean of worst 5% terminal real wealth
  fan: { year: number; p5: number; p50: number; p95: number }[];
};

export type SimResult = { model: string; config: SimConfig; historyMonths: number; main: SimSummary; alternatives: SimSummary[]; notes: string[] };

export function validateSim(c: SimConfig): string | null {
  if (!Number.isFinite(c.years) || c.years < 1 || c.years > SIM_LIMITS.maxYears) return `years must be between 1 and ${SIM_LIMITS.maxYears}`;
  if (!Number.isInteger(c.paths) || c.paths < 10 || c.paths > SIM_LIMITS.maxPaths) return `paths must be a whole number between 10 and ${SIM_LIMITS.maxPaths}`;
  if (c.paths * c.years * 12 > SIM_LIMITS.maxPathMonths) return "paths × months is above the computation limit";
  if (c.blockMonths < 1 || c.blockMonths > 120) return "blockMonths must be between 1 and 120";
  if (c.withdrawalPct < 0 || c.withdrawalPct > 50 || c.contributionPct < 0 || c.contributionPct > 50) return "withdrawals and contributions must be between 0 and 50% a year";
  const total = Object.values(c.weights).reduce((a, b) => a + b, 0);
  if (Math.abs(total - 100) > 0.01) return "weights must sum to 100";
  if (Object.values(c.weights).some((w) => w < 0)) return "weights cannot be negative";
  return null;
}

function cholesky(A: number[][]): number[][] {
  const n = A.length;
  const L = A.map(() => Array(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  return L;
}

function normal(r: () => number): number {
  return Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
}

function studentT(r: () => number, nu: number): number {
  let chi = 0;
  for (let i = 0; i < nu; i++) chi += normal(r) ** 2;
  return normal(r) / Math.sqrt(chi / nu);
}

function run(input: SimInput, c: SimConfig, method: SimMethod, blockMonths: number): SimSummary {
  const R = rng(c.seed);
  const rows = input.rows;
  const T = c.years * 12;
  const sleeves = Object.keys(c.weights).filter((s) => c.weights[s] > 0);
  const w = sleeves.map((s) => c.weights[s] / 100);
  const terminal: number[] = [];
  const mdd: number[] = [];
  const under: number[] = [];
  let depleted = 0;
  const yearly: number[][] = Array.from({ length: c.years }, () => []);
  // regime pools and transitions
  const states = [...new Set(rows.map((r) => r.regime).filter((x): x is string => !!x && x !== "unknown"))];
  const pools = new Map(states.map((s) => [s, rows.map((r, i) => (r.regime === s ? i : -1)).filter((i) => i >= 0)]));
  const trans = new Map(states.map((s) => [s, states.map(() => 0)]));
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1].regime;
    const b = rows[i].regime;
    if (a && b && trans.has(a) && states.includes(b)) trans.get(a)![states.indexOf(b)]++;
  }
  // Student-t parameters
  const mus = sleeves.map((s) => mean(rows.map((r) => r.sleeves[s])));
  const sds = sleeves.map((s) => sd(rows.map((r) => r.sleeves[s])));
  const corr = sleeves.map((a, i) => sleeves.map((b, j) => {
    const xa = rows.map((r) => r.sleeves[a]);
    const xb = rows.map((r) => r.sleeves[b]);
    return mean(xa.map((x, k) => (x - mus[i]) * (xb[k] - mus[j]))) / (sds[i] * sds[j]) * (rows.length / (rows.length - 1));
  }));
  const L = cholesky(corr);
  const nu = 4;
  const tScale = Math.sqrt((nu - 2) / nu);

  for (let p = 0; p < c.paths; p++) {
    let wealth = 1;
    let price = 1;
    let peak = 1;
    let worst = 0;
    let longest = 0;
    let cur = 0;
    let dead = false;
    let idx = Math.floor(R() * rows.length);
    let state = rows[idx].regime && pools.has(rows[idx].regime!) ? rows[idx].regime! : states[0];
    for (let t = 0; t < T; t++) {
      let row = rows[idx];
      if (method === "block") {
        idx = t === 0 || R() < 1 / blockMonths ? Math.floor(R() * rows.length) : (idx + 1) % rows.length;
        row = rows[idx];
      } else if (method === "regime" && states.length) {
        if (t > 0) {
          const counts = trans.get(state)!;
          const tot = counts.reduce((a, b) => a + b, 0);
          let u = R() * tot;
          let k = 0;
          while (k < counts.length - 1 && u >= counts[k]) u -= counts[k++];
          state = states[k];
        }
        const pool = pools.get(state)!;
        row = rows[pool[Math.floor(R() * pool.length)]];
      } else {
        row = rows[Math.floor(R() * rows.length)];
      }
      let r: number;
      if (method === "student_t") {
        const z = sleeves.map(() => studentT(R, nu) * tScale);
        const x = L.map((li) => li.reduce((a, v, k) => a + v * z[k], 0));
        r = sleeves.reduce((a, _, i) => a + w[i] * (mus[i] + sds[i] * x[i]), 0);
      } else {
        r = sleeves.reduce((a, s, i) => a + w[i] * row.sleeves[s], 0);
      }
      price *= 1 + row.inflation / 100;
      if (!dead) {
        wealth = wealth * (1 + r / 100 - c.costBps / 10000 / 12) + (price * (c.contributionPct - c.withdrawalPct)) / 100 / 12;
        if (wealth <= 0) {
          wealth = 0;
          dead = true;
        }
      }
      const real = wealth / price;
      peak = Math.max(peak, real);
      worst = Math.min(worst, peak > 0 ? real / peak - 1 : -1);
      cur = real < peak ? cur + 1 : 0;
      longest = Math.max(longest, cur);
      if ((t + 1) % 12 === 0) yearly[(t + 1) / 12 - 1].push(real);
    }
    if (dead) depleted++;
    terminal.push(wealth / price);
    mdd.push(worst * 100);
    under.push(longest / 12);
  }
  const sorted = [...terminal].sort((a, b) => a - b);
  const tail = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.05)));
  const med = quantile(terminal, 0.5);
  return {
    method, blockMonths,
    terminalReal: { p5: quantile(terminal, 0.05), p25: quantile(terminal, 0.25), p50: med, p75: quantile(terminal, 0.75), p95: quantile(terminal, 0.95) },
    realCagrMedian: med > 0 ? (Math.pow(med, 1 / c.years) - 1) * 100 : -100,
    depletionProbability: depleted / c.paths,
    maxDrawdown: { p50: quantile(mdd, 0.5), p95: quantile(mdd, 0.05) },
    longestUnderwaterYears: { p50: quantile(under, 0.5), p95: quantile(under, 0.95) },
    expectedShortfallTerminal: mean(tail),
    fan: yearly.map((v, y) => ({ year: y + 1, p5: quantile(v, 0.05), p50: quantile(v, 0.5), p95: quantile(v, 0.95) }))
  };
}

export function simulate(input: SimInput, c: SimConfig): SimResult {
  const err = validateSim(c);
  if (err) throw new Error(err);
  if (input.rows.length < 60) throw new Error("At least 60 months of joint history are needed");
  const main = run(input, c, c.method, c.blockMonths);
  const alternatives = [
    ...[6, 12, 36].filter((b) => !(c.method === "block" && b === c.blockMonths)).map((b) => run(input, { ...c, paths: Math.min(c.paths, 500) }, "block", b)),
    ...(c.method !== "regime" ? [run(input, { ...c, paths: Math.min(c.paths, 500) }, "regime", c.blockMonths)] : []),
    ...(c.method !== "student_t" ? [run(input, { ...c, paths: Math.min(c.paths, 500) }, "student_t", c.blockMonths)] : [])
  ];
  return {
    model: SIM_MODEL_VERSION, config: c, historyMonths: input.rows.length, main, alternatives,
    notes: [
      "Paths are resampled from the history shown; they cannot contain environments that history does not.",
      "Synthetic sleeve returns in the history (long volatility, and trend before 1985) carry their model assumptions into every path.",
      "Wealth is in real terms: 1.0 is the starting purchasing power.",
      "A simulated 100-year path is not evidence about the next 100 years."
    ]
  };
}
