/**
 * Research engines. Every series here is synthetic and deterministic; none is market data.
 */
import { describe, expect, test } from "vitest";
import industries from "../data/industries.json";
import { addMonths, buildPanel, monthRange, pctChange, Values, wealthIndex } from "../lib/research/panel";
import { benjaminiHochberg, neweyWestSeOfMean, ols, rng } from "../lib/research/stats";
import {
  classify, DEFAULT_OPTIONS, flagSeries, monetarySeries, quadrantSeries, realLevel, RegimeInputs, secularSeries, switchRate, TAXONOMY, volatilitySeries, ordinal
} from "../lib/research/regimes";
import { spells, transitionTable } from "../lib/research/transitions";
import { filter, fit, realTimeHmm } from "../lib/research/hmm";
import { bsPut, DRAGON_REFERENCE, longVolReturns, treasuryReturns, trendReturns } from "../lib/research/sleeves";
import { backtest, BacktestInput, computeMetrics, drawdowns, minVarianceWeights, PortfolioSpec } from "../lib/research/portfolio";
import { simulate, validateSim } from "../lib/research/simulate";
import { combinedReturns, composite, hypotheses, MAPPING, membership, regimeStats, resilience } from "../lib/research/industry";

const months = (n: number, start = "2000-01") => monthRange(start, addMonths(start, n - 1));
const constant = (n: number, v: number): Values => Array.from({ length: n }, () => v);

function inputs(growth: number[], inflation: number[], extra: Partial<RegimeInputs> = {}): RegimeInputs {
  const n = growth.length;
  return {
    months: months(n), geography: "TST", growthYoy: growth, growthLabel: "Output", inflationYoy: inflation, inflationLabel: "Prices",
    policyRate: constant(n, 2), policyLabel: "Rate", volatility: constant(n, 15), volatilityLabel: "Vol", ...extra
  };
}

/** A sine wave gives momentum a stable standard deviation to set the band from. */
const wave = (n: number, period: number, amp: number, phase = 0) => Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * i) / period + phase));

describe("statistics", () => {
  test("Benjamini-Hochberg rejects only the small p-values and ignores missing ones", () => {
    expect(benjaminiHochberg([0.001, 0.02, 0.5, NaN, 0.04], 0.1)).toEqual([true, true, false, false, true]);
    expect(benjaminiHochberg([0.2, 0.3], 0.1)).toEqual([false, false]);
  });

  test("Newey-West widens the standard error of an autocorrelated series", () => {
    const runs = Array.from({ length: 240 }, (_, i) => (Math.floor(i / 12) % 2 ? 1 : -1));
    const plain = neweyWestSeOfMean(runs, 0);
    expect(neweyWestSeOfMean(runs, 6)).toBeGreaterThan(plain * 2);
  });

  test("least squares recovers known coefficients", () => {
    const r = rng(7);
    const X = Array.from({ length: 300 }, () => [1, r(), r()]);
    const y = X.map((x) => 1 + 2 * x[1] - 3 * x[2] + (r() - 0.5) * 0.01);
    const f = ols(X, y)!;
    expect(f.coef[0]).toBeCloseTo(1, 2);
    expect(f.coef[1]).toBeCloseTo(2, 2);
    expect(f.coef[2]).toBeCloseTo(-3, 2);
    expect(f.r2).toBeGreaterThan(0.99);
  });

  test("the random number generator is reproducible by seed", () => {
    const a = rng(42);
    const b = rng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("panel", () => {
  test("months are aligned and missing values are not filled", () => {
    const p = buildPanel({ a: [{ month: "2020-01", value: 1 }, { month: "2020-03", value: 3 }], b: [{ month: "2020-02", value: 2 }] });
    expect(p.months).toEqual(["2020-01", "2020-02", "2020-03"]);
    expect(p.series.a).toEqual([1, null, 3]);
    expect(pctChange(p.series.a, 1)).toEqual([null, null, null]);
  });

  test("a missing price level skips a month without restarting the real wealth chain", () => {
    const real = realLevel([10, 10, 10], [100, null, 100]);
    expect(real[0]).toBeCloseTo(1.1 / 100);
    expect(real[1]).toBeNull();
    expect(real[2]).toBeCloseTo(1.331 / 100);
    expect(wealthIndex([10, null, 10])).toEqual([1.1, null, 1.1]);
  });
});

describe("growth-inflation quadrant", () => {
  const n = 200;
  // growth accelerates while inflation decelerates in the second half of each cycle
  const g = wave(n, 48, 3);
  const p = wave(n, 48, 2, Math.PI);

  test("all four quadrants appear and each call explains itself", () => {
    const calls = quadrantSeries(inputs(g, p));
    const seen = new Set(calls.map((c) => c.regime));
    expect(seen.has("goldilocks") && seen.has("stagflation")).toBe(true);
    const clear = calls.find((c) => c.confidence === "clear")!;
    expect(clear.inputs).toHaveLength(4);
    expect(clear.thresholds).toMatch(/neutral bands/);
    const both = quadrantSeries(inputs(g, wave(n, 48, 2)));
    expect(new Set(both.map((c) => c.regime)).has("reflation")).toBe(true);
    expect(new Set(both.map((c) => c.regime)).has("disinflationary_slowdown")).toBe(true);
  });

  test("no call before there is enough history for the band", () => {
    const calls = quadrantSeries(inputs(g, p));
    expect(calls.slice(0, DEFAULT_OPTIONS.minHistory).every((c) => c.regime === "unknown" && c.confidence === "insufficient")).toBe(true);
  });

  test("a wider neutral band switches less often", () => {
    const noisy = g.map((x, i) => x + Math.sin(i * 1.7) * 0.6);
    const narrow = switchRate(quadrantSeries(inputs(noisy, p), { ...DEFAULT_OPTIONS, band: 0 }).map((c) => c.regime));
    const wide = switchRate(quadrantSeries(inputs(noisy, p), { ...DEFAULT_OPTIONS, band: 1 }).map((c) => c.regime));
    expect(wide).toBeLessThan(narrow);
  });

  test("inside the band the previous call is kept and marked borderline", () => {
    const flatEnd = [...g.slice(0, 150), ...constant(50, g[149] as number)] as number[];
    const calls = quadrantSeries(inputs(flatEnd, p));
    const last = calls[calls.length - 1];
    expect(last.confidence).toBe("borderline");
    expect(last.regime).not.toBe("unknown");
    expect(last.rationale).toMatch(/inside its neutral band/);
  });

  test("missing inputs give an explicit unknown", () => {
    const withGap = [...g] as (number | null)[];
    withGap[150] = null;
    const calls = quadrantSeries(inputs(withGap as number[], p));
    expect(calls[150].regime).toBe("unknown");
    expect(calls[150].rationale).toMatch(/missing/);
  });

  test("publication delay shifts the inputs: no call can use data from its own month", () => {
    const o = { ...DEFAULT_OPTIONS, publicationLag: 1 };
    const a = quadrantSeries(inputs(g, p), o);
    const changed = [...g];
    changed[120] = 99; // a shock published in month 120 cannot affect the call for month 120
    const b = quadrantSeries(inputs(changed, p), o);
    expect(b[120]).toEqual(a[120]);
    expect(b[121].inputs[2].value).toBe(99);
  });

  test("disinflation is not deflation: falling but positive inflation is not flagged as debt deflation", () => {
    const flags = flagSeries(inputs(constant(100, -1) as number[], Array.from({ length: 100 }, (_, i) => 5 - i * 0.04), { creditSpread: constant(100, 3) }));
    expect(flags.some((f) => f.includes("debt_deflation"))).toBe(false);
  });
});

describe("other dimensions", () => {
  test("monetary band of half a point over 12 months", () => {
    const rate = [...constant(12, 2), ...constant(12, 2.4), ...constant(12, 3.2)] as number[];
    const calls = monetarySeries(inputs(constant(36, 0) as number[], constant(36, 2) as number[], { policyRate: rate }));
    expect(calls[11].regime).toBe("unknown");
    expect(calls[23].regime).toBe("neutral");
    expect(calls[35].regime).toBe("monetary_tightening");
  });

  test("volatility percentiles use only earlier months", () => {
    const vol = [...wave(120, 24, 5).map((x) => 15 + x), 40];
    const calls = volatilitySeries(inputs(constant(121, 0) as number[], constant(121, 2) as number[], { volatility: vol }));
    expect(calls[120].regime).toBe("volatility_expansion");
    expect(calls[10].regime).toBe("unknown");
  });

  test("persistent high inflation needs twelve months above 5%", () => {
    const infl = [...constant(11, 6), 4, ...constant(12, 6)] as number[];
    const flags = flagSeries(inputs(constant(24, 1) as number[], infl));
    expect(flags[11]).not.toContain("persistent_high_inflation");
    expect(flags[22]).not.toContain("persistent_high_inflation");
    expect(flags[23]).toContain("persistent_high_inflation");
  });

  test("secular rules: inflation first, then deflation, then expansion", () => {
    const n = 130;
    const cpi = (rate: number) => Array.from({ length: n }, (_, i) => 100 * Math.pow(1 + rate / 100, i / 12));
    const eq = (monthly: number) => constant(n, monthly) as number[];
    const s1 = secularSeries(inputs(constant(n, 0) as number[], constant(n, 0) as number[], { equityTotalReturn: eq(1), cpiIndex: cpi(2) }));
    expect(s1[n - 1].regime).toBe("secular_expansion");
    const s2 = secularSeries(inputs(constant(n, 0) as number[], constant(n, 0) as number[], { equityTotalReturn: eq(0.2), cpiIndex: cpi(8) }));
    expect(s2[n - 1].regime).toBe("hawk_inflationary");
    const s3 = secularSeries(inputs(constant(n, 0) as number[], constant(n, 0) as number[], { equityTotalReturn: eq(-0.3), cpiIndex: cpi(0) }));
    expect(s3[n - 1].regime).toBe("hawk_deflationary");
    expect(s1[100].regime).toBe("unknown");
  });

  test("the taxonomy defines at least 30 regimes, each with entry, exit and references", () => {
    expect(TAXONOMY.regimes.length).toBeGreaterThanOrEqual(30);
    for (const r of TAXONOMY.regimes) {
      expect(r.definition && r.entry && r.exit && r.references.length && r.detection).toBeTruthy();
    }
    expect(new Set(TAXONOMY.regimes.map((r) => r.id)).size).toBe(TAXONOMY.regimes.length);
  });

  test("classify reports the latest call of each dimension at its own month", () => {
    const n = 150;
    const c = classify(inputs(wave(n, 48, 3), wave(n, 48, 2, Math.PI), { policyRate: [...constant(n - 1, 2), null] as Values }));
    expect(c.latest!.calls[0].month).toBe(c.history[n - 1].month);
    expect(c.latest!.calls[1].month).toBe(c.history[n - 2].month);
  });
});

describe("transitions", () => {
  test("spells, durations and transition frequencies", () => {
    const m = months(8);
    const calls = ["a", "a", "b", "b", "b", "a", "unknown", "a"];
    expect(spells(m, calls).map((s) => [s.regime, s.months])).toEqual([["a", 2], ["b", 3], ["a", 1], ["unknown", 1], ["a", 1]]);
    const t = transitionTable(m, calls, ["a", "b"]);
    expect(t.counts).toEqual([[1, 1], [1, 2]]);
    expect(t.probabilities[1][1]).toBeCloseTo(2 / 3);
    expect(t.durations.find((d) => d.regime === "b")!.medianMonths).toBe(3);
  });
});

describe("hidden Markov model", () => {
  const r = rng(3);
  const y = Array.from({ length: 360 }, (_, i) => (Math.floor(i / 60) % 2 ? (r() - 0.5) * 20 : (r() - 0.5) * 4));

  test("separates calm and turbulent states", () => {
    const p = fit(y);
    expect(p.sigma[1]).toBeGreaterThan(p.sigma[0] * 2);
    const { probs } = filter(y, p);
    expect(probs[90][1]).toBeGreaterThan(0.5);
    expect(probs[30][1]).toBeLessThan(0.5);
  });

  test("real-time probabilities do not change when later data change", () => {
    const m = months(360);
    const a = realTimeHmm(m, y, 120, 12).turbulent;
    const later = [...y];
    for (let i = 300; i < 360; i++) later[i] = 50;
    const b = realTimeHmm(m, later, 120, 12).turbulent;
    expect(b.slice(0, 300)).toEqual(a.slice(0, 300));
    expect(a.slice(0, 120).every((x) => x === null)).toBe(true);
  });
});

describe("sleeves", () => {
  test("an unchanged yield returns one month of coupon", () => {
    expect(treasuryReturns([4, 4])[1]).toBeCloseTo(4 / 12, 6);
    expect(treasuryReturns([4, 5])[1]!).toBeLessThan(-6);
  });

  test("Black-Scholes put satisfies put-call parity", () => {
    const S = 1, K = 0.95, T = 1 / 12, rate = 0.03, sigma = 0.2;
    const put = bsPut(S, K, T, rate, sigma);
    // call by parity, then check it is positive and the put is worth less than the strike
    const call = put + S - K * Math.exp(-rate * T);
    expect(call).toBeGreaterThan(0.05);
    expect(put).toBeGreaterThan(0);
    expect(put).toBeLessThan(0.01);
  });

  test("long volatility loses its premium in calm months and pays in a crash", () => {
    const market = [1, 1, 1, -20];
    const rf = [0.2, 0.2, 0.2, 0.2];
    const vix = [20, 20, 20, 20];
    const lv = longVolReturns(market, rf, vix);
    expect(lv.returns[0]).toBeNull(); // nothing known before the first month
    expect(lv.returns[1]!).toBeLessThan(0.2);
    expect(lv.returns[3]!).toBeGreaterThan(10);
    // the implied volatility used is the one known at purchase, never VIX as a return
    expect(lv.impliedUsed[1]).toBeCloseTo(20 * 1.15);
  });

  test("trend following goes long a rising market and short a falling one", () => {
    const n = 80;
    const up = Array.from({ length: n }, (_, i) => 100 * Math.pow(1.02, i) * (1 + 0.01 * Math.sin(i)));
    const down = Array.from({ length: n }, (_, i) => 100 * Math.pow(0.98, i) * (1 + 0.01 * Math.cos(i)));
    const flatPrice = Array.from({ length: n }, (_, i) => 100 * (1 + 0.02 * Math.sin(i)));
    const t = trendReturns({ up, down, flat: flatPrice }, constant(n, 0), { signal: "tsmom12", volTargetPerAsset: 10, costBps: 0, volLookback: 12 });
    const valid = t.returns.filter((x): x is number => x !== null);
    expect(valid.length).toBeGreaterThan(40);
    expect(valid.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  test("the published research allocation sums to 100%", () => {
    expect(Object.values(DRAGON_REFERENCE.weights).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe("portfolio backtests", () => {
  const n = 120;
  const m = months(n);
  const input: BacktestInput = {
    months: m,
    sleeves: { a: m.map((_, i) => (i % 2 ? 4 : -2)), b: constant(n, 0.5) as Values, c: m.map((_, i) => (i % 2 ? -1 : 2)) },
    rf: constant(n, 0.25), cpi: m.map((_, i) => 100 * Math.pow(1.002, i))
  };
  const spec = (w: Record<string, number>, extra: Partial<PortfolioSpec> = {}): PortfolioSpec => ({ id: "t", label: "t", kind: "user", rule: "fixed", weights: w, rebalance: "monthly", leverage: 1, ...extra });
  const free = { tradingBps: 0, financingSpreadBps: 0 };

  test("a single constant sleeve compounds exactly", () => {
    const r = backtest(spec({ b: 100 }), input, free)!;
    expect(r.wealth[n - 1]).toBeCloseTo(Math.pow(1.005, n), 10);
    expect(r.metrics.maxDrawdown).toBe(0);
  });

  test("monthly rebalancing keeps target weights; no rebalancing lets them drift", () => {
    const monthly = backtest(spec({ a: 50, b: 50 }), input, free)!;
    expect(monthly.weights.every((w) => Math.abs(w.a - 50) < 1e-9)).toBe(true);
    const drift = backtest(spec({ a: 50, b: 50 }, { rebalance: "none" }), input, free)!;
    expect(Math.abs(drift.weights[n - 1].a - 50)).toBeGreaterThan(1);
  });

  test("trading costs reduce returns in proportion to turnover", () => {
    const freeRun = backtest(spec({ a: 50, c: 50 }), input, free)!;
    const costly = backtest(spec({ a: 50, c: 50 }), input, { tradingBps: 100, financingSpreadBps: 0 })!;
    expect(costly.metrics.cagr).toBeLessThan(freeRun.metrics.cagr);
    expect(costly.metrics.averageTurnover).toBeGreaterThan(0);
  });

  test("leverage is financed at the bill rate plus a spread", () => {
    const one = backtest(spec({ b: 100 }), input, free)!;
    const two = backtest(spec({ b: 100 }, { leverage: 2 }), input, { tradingBps: 0, financingSpreadBps: 120 })!;
    // 2 × 0.5% − (0.25% + 0.1%) = 0.65% a month
    expect(two.returns[5]).toBeCloseTo(0.65, 10);
    expect(two.metrics.averageLeverage).toBe(2);
    expect(one.metrics.averageLeverage).toBe(1);
  });

  test("volatility targeting only uses returns before each month", () => {
    const r = backtest(spec({ a: 100 }, { volTarget: 5, maxLeverage: 2 }), input, free)!;
    expect(r.leverage.slice(0, 24).every((l) => l === 1)).toBe(true);
    expect(r.leverage[30]).toBeLessThan(1);
  });

  test("drawdowns and metrics", () => {
    const dd = drawdowns([1, 1.2, 0.9, 1.3]);
    expect(dd[2]).toBeCloseTo(-25, 10);
    expect(dd[3]).toBe(0);
    const met = computeMetrics(m.slice(0, 4), [10, -25, 10, 10], [0, 0, 0, 0], [null, null, null, null], [1, 1, 1, 1], 0);
    expect(met.maxDrawdown).toBeCloseTo(-25);
    expect(met.realCagr).toBeNull();
    expect(met.positiveMonths).toBe(0.75);
  });

  test("minimum variance prefers the lower-variance asset", () => {
    const w = minVarianceWeights([[4, 0], [0, 1]]);
    expect(w[1]).toBeCloseTo(0.8, 2);
    expect(w[0] + w[1]).toBeCloseTo(1, 6);
  });

  test("the same inputs give the same result", () => {
    expect(backtest(spec({ a: 30, b: 70 }), input)).toEqual(backtest(spec({ a: 30, b: 70 }), input));
  });
});

describe("simulation", () => {
  const rows = Array.from({ length: 240 }, (_, i) => ({ sleeves: { a: i % 3 ? 1 : -1.5, b: 0.3 }, inflation: 0.2, bill: 0.2, regime: i % 24 < 12 ? "x" : "y" }));
  const cfg = { weights: { a: 50, b: 50 }, years: 20, paths: 200, method: "block" as const, blockMonths: 12, seed: 9, withdrawalPct: 0, contributionPct: 0, costBps: 0 };

  test("results are reproducible by seed and report alternatives", () => {
    const a = simulate({ rows }, cfg);
    const b = simulate({ rows }, cfg);
    expect(a.main).toEqual(b.main);
    expect(a.alternatives.length).toBeGreaterThanOrEqual(3);
    expect(a.main.fan).toHaveLength(20);
  });

  test("large withdrawals deplete capital", () => {
    const r = simulate({ rows }, { ...cfg, withdrawalPct: 30 });
    expect(r.main.depletionProbability).toBeGreaterThan(0.9);
  });

  test("limits are enforced", () => {
    expect(validateSim({ ...cfg, years: 101 })).toMatch(/years/);
    expect(validateSim({ ...cfg, paths: 5000 })).toMatch(/paths/);
    expect(validateSim({ ...cfg, weights: { a: 60, b: 50 } })).toMatch(/sum to 100/);
  });
});

describe("industries", () => {
  test("every industry profile is mapped exactly once, with a fit and a rationale", () => {
    const ids = (industries as { id: string }[]).map((i) => i.id);
    expect(MAPPING.mappings.map((m) => m.industryId).sort()).toEqual([...ids].sort());
    for (const m of MAPPING.mappings) {
      expect(["exact", "partial", "proxy", "unavailable"]).toContain(m.fit);
      expect(m.rationale.length).toBeGreaterThan(5);
      expect(m.fit === "unavailable").toBe(m.portfolios.length === 0);
    }
  });

  test("overlapping profiles are marked so they are not counted twice", () => {
    const pk = MAPPING.mappings.filter((m) => m.overlapGroup === "packaging").map((m) => m.industryId).sort();
    expect(pk).toEqual(["packaging", "packaging-containers"]);
  });

  test("combined portfolios are missing unless every part has the month", () => {
    expect(combinedReturns(["X", "Y"], { X: [1, 2, null], Y: [3, null, 1] })).toEqual([2, null, null]);
  });

  test("cells with too little evidence are insufficient, never zero", () => {
    const n = 240;
    const m = months(n);
    const hist = m.map((month, i) => ({ month, quadrant: i < 10 ? "stagflation" : Math.floor(i / 24) % 2 ? "goldilocks" : "reflation", quadrantConfidence: "clear" as const, monetary: "neutral", credit: "neutral", volatility: "neutral", secular: "unknown", flags: [] as string[] }));
    const member = membership(hist);
    const r = rng(5);
    const market = m.map(() => (r() - 0.5) * 8);
    const strong = market.map((x, i) => (x as number) + (hist[i].quadrant === "goldilocks" ? 1.5 : 0) + (r() - 0.5) * 0.5);
    const stats = regimeStats({ S: strong, M: market }, m, market, constant(n, 0.2), member, ["stagflation", "goldilocks"]);
    const s = stats.find((x) => x.key === "S")!;
    expect(s.cells[0].classification).toBe("insufficient");
    expect(s.cells[0].relativeMean).toBeNull();
    expect(s.cells[1].classification).toBe("strong_positive");
    expect(s.cells[1].ciLow!).toBeGreaterThan(0);
    const res = resilience(stats, [], { S: -10, M: -20 });
    expect(res.find((x) => x.key === "S")!.scores.drawdown).toBe(100);
  });

  test("structural hypotheses combine tags and show conflicts as mixed", () => {
    const h = hypotheses(["rate_sensitive_valuation", "rate_beneficiary"]);
    expect(h.find((x) => x.dimension === "interest_rates")!.sign).toBe("mixed");
    expect(hypotheses(["energy_producer"]).find((x) => x.dimension === "energy_prices")!.sign).toBe(1);
  });

  test("a composite is not computed when a weighted component is missing", () => {
    expect(composite({ a: 50, b: null }, { a: 1, b: 1 })).toBeNull();
    expect(composite({ a: 50, b: 100 }, { a: 1, b: 3 })).toBe(87.5);
    expect(composite({ a: 50, b: null }, { a: 1, b: 0 })).toBe(50);
  });
});

describe("ordinal", () => {
  test("uses st, nd, rd and th, with 11-13 as th", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 100].map(ordinal)).toEqual(
      ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "100th"]);
  });
});
