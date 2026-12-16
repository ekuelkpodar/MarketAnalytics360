/**
 * Small, dependency-free statistics used by the research engines. Every function is pure and
 * deterministic, so results are reproducible from the same inputs.
 */

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Sample standard deviation (n - 1). */
export function sd(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Share of values in `xs` at or below `x` (0 to 1). */
export function percentileRank(xs: number[], x: number): number {
  if (!xs.length) return NaN;
  return xs.filter((v) => v <= x).length / xs.length;
}

/**
 * Newey-West (Bartlett kernel) standard error of the mean of a series, robust to
 * autocorrelation up to `lags` periods. Regime months come in runs, so a plain standard error
 * would overstate precision.
 */
export function neweyWestSeOfMean(xs: number[], lags: number): number {
  const n = xs.length;
  if (n < 3) return NaN;
  const m = mean(xs);
  const e = xs.map((x) => x - m);
  let s = e.reduce((a, v) => a + v * v, 0) / n;
  for (let l = 1; l <= Math.min(lags, n - 1); l++) {
    let c = 0;
    for (let t = l; t < n; t++) c += e[t] * e[t - l];
    s += 2 * (1 - l / (lags + 1)) * (c / n);
  }
  return Math.sqrt(Math.max(s, 0) / n);
}

/** Standard normal cumulative distribution (Abramowitz-Stegun 7.1.26, error < 1.5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

export const twoSidedP = (z: number) => (Number.isFinite(z) ? 2 * (1 - normalCdf(Math.abs(z))) : NaN);

/**
 * Benjamini-Hochberg: which p-values are discoveries at false-discovery rate `q`. NaN p-values
 * are never discoveries and are not counted in the number of tests.
 */
export function benjaminiHochberg(ps: number[], q: number): boolean[] {
  const idx = ps.map((p, i) => [p, i] as const).filter(([p]) => Number.isFinite(p)).sort((a, b) => a[0] - b[0]);
  const m = idx.length;
  let cutoff = -1;
  idx.forEach(([p], k) => {
    if (p <= ((k + 1) / m) * q) cutoff = k;
  });
  const out = ps.map(() => false);
  for (let k = 0; k <= cutoff; k++) out[idx[k][1]] = true;
  return out;
}

/** Solve A x = b by Gaussian elimination with partial pivoting. Returns null if singular. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export function invert(A: number[][]): number[][] | null {
  const n = A.length;
  const cols: number[][] = [];
  for (let j = 0; j < n; j++) {
    const e = Array.from({ length: n }, (_, i) => (i === j ? 1 : 0));
    const x = solve(A, e);
    if (!x) return null;
    cols.push(x);
  }
  return Array.from({ length: n }, (_, i) => cols.map((c) => c[i]));
}

export type OlsResult = {
  coef: number[];
  se: number[];
  t: number[];
  p: number[];
  r2: number;
  n: number;
  residuals: number[];
};

/**
 * Ordinary least squares with Newey-West (HAC) standard errors. `X` rows must already include
 * a leading 1 for the intercept. Returns null when the design is singular or too short.
 */
export function ols(X: number[][], y: number[], lags = 6): OlsResult | null {
  const n = y.length;
  const k = X[0]?.length ?? 0;
  if (n <= k + 2) return null;
  const XtX = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((a, r) => a + r[i] * r[j], 0)));
  const Xty = Array.from({ length: k }, (_, i) => X.reduce((a, r, t) => a + r[i] * y[t], 0));
  const inv = invert(XtX);
  if (!inv) return null;
  const coef = inv.map((r) => r.reduce((a, v, j) => a + v * Xty[j], 0));
  const residuals = y.map((v, t) => v - X[t].reduce((a, x, j) => a + x * coef[j], 0));
  const my = mean(y);
  const sst = y.reduce((a, v) => a + (v - my) ** 2, 0);
  const sse = residuals.reduce((a, v) => a + v * v, 0);
  // HAC "meat": S = sum_t u_t^2 x_t x_t' + sum_l w_l sum_t u_t u_{t-l} (x_t x_{t-l}' + x_{t-l} x_t')
  const S = Array.from({ length: k }, () => Array(k).fill(0));
  for (let t = 0; t < n; t++) for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) S[i][j] += residuals[t] ** 2 * X[t][i] * X[t][j];
  for (let l = 1; l <= lags; l++) {
    const w = 1 - l / (lags + 1);
    for (let t = l; t < n; t++) {
      const uu = residuals[t] * residuals[t - l];
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) S[i][j] += w * uu * (X[t][i] * X[t - l][j] + X[t - l][i] * X[t][j]);
    }
  }
  const V = inv.map((r) => S[0].map((_, j) => r.reduce((a, v, m) => a + v * S[m].reduce((b, s, q) => b + s * inv[q][j], 0), 0)));
  const se = V.map((r, i) => Math.sqrt(Math.max(r[i], 0)));
  const t = coef.map((c, i) => c / se[i]);
  return { coef, se, t, p: t.map(twoSidedP), r2: sst > 0 ? 1 - sse / sst : NaN, n, residuals };
}

/** Variance inflation factor of each column (excluding the intercept column 0). */
export function vif(X: number[][]): number[] {
  const k = X[0].length;
  const out: number[] = [];
  for (let j = 1; j < k; j++) {
    const y = X.map((r) => r[j]);
    const Z = X.map((r) => r.filter((_, i) => i !== j));
    const fit = ols(Z, y, 0);
    out.push(fit && fit.r2 < 1 ? 1 / (1 - fit.r2) : Infinity);
  }
  return out;
}

export function autocorrelation(xs: number[], lag = 1): number {
  const m = mean(xs);
  let num = 0;
  let den = 0;
  for (let t = 0; t < xs.length; t++) {
    den += (xs[t] - m) ** 2;
    if (t >= lag) num += (xs[t] - m) * (xs[t - lag] - m);
  }
  return den > 0 ? num / den : NaN;
}

export function skewKurt(xs: number[]): { skew: number; excessKurtosis: number } {
  const m = mean(xs);
  const n = xs.length;
  const m2 = xs.reduce((a, x) => a + (x - m) ** 2, 0) / n;
  const m3 = xs.reduce((a, x) => a + (x - m) ** 3, 0) / n;
  const m4 = xs.reduce((a, x) => a + (x - m) ** 4, 0) / n;
  return { skew: m3 / m2 ** 1.5, excessKurtosis: m4 / m2 ** 2 - 3 };
}

/** Deterministic pseudo-random numbers (mulberry32), so simulations are reproducible by seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const round = (x: number, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : NaN);
