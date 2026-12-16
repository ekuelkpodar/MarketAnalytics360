/**
 * Level 2: a two-state Gaussian hidden Markov model fitted by expectation-maximization
 * (Baum-Welch). Used on monthly market excess returns to separate calm and turbulent states.
 *
 * Real-time discipline: the model is refitted once a year on data up to that point only, and the
 * probability reported for each month is the FILTERED probability P(state | data up to that
 * month), never the smoothed probability that uses later data. These probabilities come from a
 * model that has not been shown to forecast anything; they are model outputs, not calibrated
 * odds.
 */
import { mean, sd } from "./stats";

export const HMM_MODEL_VERSION = "hmm2-gaussian-1.0";

export type HmmParams = { pi: [number, number]; A: [[number, number], [number, number]]; mu: [number, number]; sigma: [number, number] };

const dens = (x: number, m: number, s: number) => Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));

/** Forward filter: P(s_t = k | y_1..t) and the log-likelihood. */
export function filter(y: number[], p: HmmParams): { probs: [number, number][]; logLik: number } {
  const probs: [number, number][] = [];
  let prev: [number, number] = p.pi;
  let ll = 0;
  y.forEach((x, t) => {
    const prior: [number, number] = t === 0 ? p.pi : [prev[0] * p.A[0][0] + prev[1] * p.A[1][0], prev[0] * p.A[0][1] + prev[1] * p.A[1][1]];
    const a: [number, number] = [prior[0] * dens(x, p.mu[0], p.sigma[0]), prior[1] * dens(x, p.mu[1], p.sigma[1])];
    const c = a[0] + a[1] || 1e-300;
    ll += Math.log(c);
    prev = [a[0] / c, a[1] / c];
    probs.push(prev);
  });
  return { probs, logLik: ll };
}

/** Baum-Welch on a univariate series. State 1 is the higher-volatility state after fitting. */
export function fit(y: number[], iterations = 60): HmmParams {
  const m = mean(y);
  const s = sd(y);
  let p: HmmParams = { pi: [0.5, 0.5], A: [[0.95, 0.05], [0.1, 0.9]], mu: [m + 0.2 * s, m - 0.5 * s], sigma: [0.7 * s, 1.6 * s] };
  const T = y.length;
  for (let it = 0; it < iterations; it++) {
    // scaled forward-backward
    const alpha: [number, number][] = [];
    const scale: number[] = [];
    for (let t = 0; t < T; t++) {
      const prior = t === 0 ? p.pi : [alpha[t - 1][0] * p.A[0][0] + alpha[t - 1][1] * p.A[1][0], alpha[t - 1][0] * p.A[0][1] + alpha[t - 1][1] * p.A[1][1]];
      const a: [number, number] = [prior[0] * dens(y[t], p.mu[0], p.sigma[0]), prior[1] * dens(y[t], p.mu[1], p.sigma[1])];
      const c = a[0] + a[1] || 1e-300;
      scale.push(c);
      alpha.push([a[0] / c, a[1] / c]);
    }
    const beta: [number, number][] = Array.from({ length: T }, () => [1, 1] as [number, number]);
    for (let t = T - 2; t >= 0; t--) {
      const b0 = dens(y[t + 1], p.mu[0], p.sigma[0]) * beta[t + 1][0];
      const b1 = dens(y[t + 1], p.mu[1], p.sigma[1]) * beta[t + 1][1];
      beta[t] = [(p.A[0][0] * b0 + p.A[0][1] * b1) / scale[t + 1], (p.A[1][0] * b0 + p.A[1][1] * b1) / scale[t + 1]];
    }
    const gamma = alpha.map((a, t) => {
      const g0 = a[0] * beta[t][0];
      const g1 = a[1] * beta[t][1];
      return [g0 / (g0 + g1), g1 / (g0 + g1)];
    });
    const xi = [[0, 0], [0, 0]];
    for (let t = 0; t < T - 1; t++) {
      const d = [dens(y[t + 1], p.mu[0], p.sigma[0]) * beta[t + 1][0], dens(y[t + 1], p.mu[1], p.sigma[1]) * beta[t + 1][1]];
      const raw = [[alpha[t][0] * p.A[0][0] * d[0], alpha[t][0] * p.A[0][1] * d[1]], [alpha[t][1] * p.A[1][0] * d[0], alpha[t][1] * p.A[1][1] * d[1]]];
      const tot = raw[0][0] + raw[0][1] + raw[1][0] + raw[1][1] || 1e-300;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) xi[i][j] += raw[i][j] / tot;
    }
    const next: HmmParams = { pi: [gamma[0][0], gamma[0][1]], A: [[0, 0], [0, 0]], mu: [0, 0], sigma: [0, 0] };
    for (let k = 0; k < 2; k++) {
      const w = gamma.reduce((a, g) => a + g[k], 0);
      const rowTotal = xi[k][0] + xi[k][1] || 1;
      next.A[k] = [xi[k][0] / rowTotal, xi[k][1] / rowTotal];
      next.mu[k] = gamma.reduce((a, g, t) => a + g[k] * y[t], 0) / w;
      next.sigma[k] = Math.max(Math.sqrt(gamma.reduce((a, g, t) => a + g[k] * (y[t] - next.mu[k]) ** 2, 0) / w), 1e-3 * (s || 1));
    }
    p = next;
  }
  if (p.sigma[0] > p.sigma[1]) {
    p = { pi: [p.pi[1], p.pi[0]], A: [[p.A[1][1], p.A[1][0]], [p.A[0][1], p.A[0][0]]], mu: [p.mu[1], p.mu[0]], sigma: [p.sigma[1], p.sigma[0]] };
  }
  return p;
}

export type RealTimeHmm = {
  model: string;
  /** Filtered probability of the turbulent state for each month; null before the first fit. */
  turbulent: (number | null)[];
  fits: { through: string; params: HmmParams }[];
  note: string;
};

/**
 * Refit every `refitEvery` months on an expanding window (first fit after `minTrain` months) and
 * report filtered probabilities only for the months each fit is used for.
 */
export function realTimeHmm(months: string[], y: (number | null)[], minTrain = 240, refitEvery = 12): RealTimeHmm {
  const turbulent: (number | null)[] = months.map(() => null);
  const fits: RealTimeHmm["fits"] = [];
  const firstValid = y.findIndex((x) => x !== null);
  if (firstValid < 0) return { model: HMM_MODEL_VERSION, turbulent, fits, note: "No data." };
  for (let end = firstValid + minTrain; end < months.length; end += refitEvery) {
    const train = y.slice(firstValid, end);
    if (train.some((x) => x === null)) break;
    const params = fit(train as number[]);
    fits.push({ through: months[end - 1], params });
    const upto = Math.min(end + refitEvery, months.length);
    const seq = y.slice(firstValid, upto);
    if (seq.some((x) => x === null)) break;
    const { probs } = filter(seq as number[], params);
    for (let t = end; t < upto; t++) turbulent[t] = probs[t - firstValid][1];
  }
  return {
    model: HMM_MODEL_VERSION, turbulent, fits,
    note: "Two-state Gaussian hidden Markov model on monthly U.S. market excess returns, refitted each year on data available at the time. Filtered (not smoothed) probabilities. Not validated as a forecast; shown to compare with the rule-based volatility regime."
  };
}
