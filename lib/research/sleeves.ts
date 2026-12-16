/**
 * Return series for the five Dragon-inspired sleeves and for cash. Each series says what kind of
 * number it is. None of these is a replication of Artemis Capital Management's implementation.
 *
 * - observed: published total returns (Fama-French market portfolio, Treasury bill).
 * - derived: calculated from a published price or yield with a stated formula (10-year Treasury
 *   from the constant-maturity yield; gold from the monthly average price).
 * - published-research: a strategy return published by a research group (AQR time-series momentum).
 * - synthetic: our own model of a strategy (put-buying long volatility; spot-signal commodity trend).
 */
import { pctChange, rollingVol, Values } from "./panel";
import { normalCdf } from "./stats";

export type Provenance = "observed" | "derived" | "published-research" | "synthetic";

export type SleeveSeries = {
  id: string;
  label: string;
  returns: Values; // % per month, total return in USD
  provenance: Provenance;
  method: string;
  limitations: string[];
};

/** Monthly total return of a par 10-year bond bought at last month's yield and priced at this month's. */
export function treasuryReturns(yieldPct: Values): Values {
  return yieldPct.map((y1, i) => {
    const y0 = i ? yieldPct[i - 1] : null;
    if (y0 === null || y1 === null) return null;
    const c = y0 / 100;
    const y = y1 / 100;
    const periods = 2 * (10 - 1 / 12);
    const disc = Math.pow(1 + y / 2, -periods);
    const price = y === 0 ? c / 2 * periods + 1 : (c / y) * (1 - disc) + disc;
    return (price - 1 + c / 12) * 100;
  });
}

export function bsPut(S: number, K: number, T: number, r: number, sigma: number): number {
  if (sigma <= 0 || T <= 0) return Math.max(K - S, 0);
  const d1 = (Math.log(S / K) + (r + sigma * sigma / 2) * T) / (sigma * Math.sqrt(T));
  const d2 = d1 - sigma * Math.sqrt(T);
  return K * Math.exp(-r * T) * normalCdf(-d2) - S * normalCdf(-d1);
}

export type LongVolOptions = {
  /** Strike as a fraction of the index level, e.g. 0.95 = 5% out of the money. */
  moneyness: number;
  /** Put notional as a multiple of sleeve capital. */
  notional: number;
  /** Implied over realized volatility when VIX is not available (before 1990). */
  impliedOverRealized: number;
  /** Extra implied volatility of out-of-the-money puts relative to VIX (skew), as a multiplier. */
  skew: number;
  /** Bid-ask and execution cost as a share of the premium paid. */
  spread: number;
};
export const LONG_VOL_DEFAULTS: LongVolOptions = { moneyness: 0.95, notional: 1, impliedOverRealized: 1.2, skew: 1.15, spread: 0.05 };

/**
 * Synthetic long-volatility sleeve: Treasury-bill collateral plus a one-month put on the U.S.
 * market bought each month and held to expiry, priced with Black-Scholes at the volatility known
 * at purchase (VIX, or trailing realized volatility before 1990). Payoff uses the month's market
 * total return, so dividends slightly understate it, and nothing happens inside the month: an
 * active manager could monetize gains intra-month, which this cannot.
 */
export function longVolReturns(marketPct: Values, rfPct: Values, vix: Values, o: LongVolOptions = LONG_VOL_DEFAULTS): { returns: Values; impliedUsed: Values; premium: Values } {
  const realized = rollingVol(marketPct, 12);
  const impliedUsed: Values = marketPct.map(() => null);
  const premium: Values = marketPct.map(() => null);
  const returns = marketPct.map((m, i) => {
    if (i === 0 || m === null || rfPct[i] === null) return null;
    const known = vix[i - 1] ?? (realized[i - 1] !== null ? (realized[i - 1] as number) * o.impliedOverRealized : null);
    if (known === null) return null;
    const sigma = (known / 100) * o.skew;
    const r = Math.log(1 + (rfPct[i] as number) / 100) * 12;
    const p = bsPut(1, o.moneyness, 1 / 12, r, sigma);
    const payoff = Math.max(o.moneyness - (1 + m / 100), 0);
    impliedUsed[i] = sigma * 100;
    premium[i] = p * 100;
    return (rfPct[i] as number) + o.notional * (payoff - p * (1 + o.spread)) * 100;
  });
  return { returns, impliedUsed, premium };
}

export type TrendSignal = "tsmom12" | "ma10" | "breakout12" | "ensemble";
export type TrendOptions = { signal: TrendSignal; volTargetPerAsset: number; costBps: number; volLookback: number };
export const TREND_DEFAULTS: TrendOptions = { signal: "ensemble", volTargetPerAsset: 10, costBps: 10, volLookback: 36 };

/** Trend signal at month i from prices up to i. `breakout` is the breakout state already updated for month i. */
function signalAt(price: Values, i: number, s: TrendSignal, breakout: number): number | null {
  const p = price[i];
  if (p === null || i < 12 || price[i - 12] === null) return null;
  const tsmom = Math.sign(p / (price[i - 12] as number) - 1);
  const window = price.slice(i - 9, i + 1);
  const ma = window.every((x) => x !== null) ? Math.sign(p - (window as number[]).reduce((a, b) => a + b, 0) / 10) : null;
  if (s === "tsmom12") return tsmom;
  if (s === "ma10") return ma;
  if (s === "breakout12") return breakout;
  return ma === null ? null : (tsmom + ma + breakout) / 3;
}

/**
 * Synthetic commodity trend sleeve from monthly SPOT prices: each month, for every commodity with
 * enough history, take the trend signal, size the position to a per-asset volatility target, and
 * earn next month's spot change; average across commodities; add Treasury-bill collateral; charge
 * costs on position changes. Spot prices omit futures roll yield (contango and backwardation),
 * which is a large part of real futures returns, so this is a reconstruction of the trend SIGNAL's
 * behavior, not of an investable futures strategy.
 */
export function trendReturns(prices: Record<string, Values>, rfPct: Values, o: TrendOptions = TREND_DEFAULTS): { returns: Values; assets: (number | null)[] } {
  const keys = Object.keys(prices);
  const n = rfPct.length;
  const rets = Object.fromEntries(keys.map((k) => [k, pctChange(prices[k], 1)]));
  const vols = Object.fromEntries(keys.map((k) => [k, rollingVol(rets[k], o.volLookback)]));
  const prevPos: Record<string, number> = {};
  const breakout: Record<string, number> = {};
  const returns: Values = Array.from({ length: n }, () => null);
  const assets: (number | null)[] = Array.from({ length: n }, () => null);
  for (let i = 1; i < n; i++) {
    if (rfPct[i] === null) continue;
    let sum = 0;
    let count = 0;
    let turnover = 0;
    for (const k of keys) {
      const p = prices[k][i - 1];
      const past = i >= 13 ? prices[k].slice(i - 13, i - 1) : [];
      if (p !== null && past.length === 12 && past.every((x) => x !== null)) {
        if (p >= Math.max(...(past as number[]))) breakout[k] = 1;
        else if (p <= Math.min(...(past as number[]))) breakout[k] = -1;
      }
      const sig = signalAt(prices[k], i - 1, o.signal, breakout[k] ?? 0);
      const v = vols[k][i - 1];
      const r = rets[k][i];
      if (sig === null || v === null || v === 0 || r === null) continue;
      const pos = Math.max(-2, Math.min(2, (sig * o.volTargetPerAsset) / v));
      sum += pos * r;
      turnover += Math.abs(pos - (prevPos[k] ?? 0));
      prevPos[k] = pos;
      count++;
    }
    if (count >= 3) {
      returns[i] = (rfPct[i] as number) + sum / count - (turnover / count) * (o.costBps / 100);
      assets[i] = count;
    }
  }
  return { returns, assets };
}

/** Collateralized published excess return: excess return plus the Treasury-bill return. */
export function collateralized(excessPct: Values, rfPct: Values): Values {
  return excessPct.map((x, i) => (x !== null && rfPct[i] !== null ? x + (rfPct[i] as number) : null));
}

export const TREND_COMMODITIES = [
  "crude_oil_wti", "natural_gas_us", "gold", "silver", "copper", "aluminum", "nickel", "zinc",
  "wheat_us_hrw", "maize", "soybeans", "sugar_world", "coffee_arabica", "cotton_a_index", "beef"
];

export const DRAGON_REFERENCE = {
  source: "Cole, C. (2020). The Allegory of the Hawk and Serpent: How to Grow and Protect Wealth for 100 Years. Artemis Capital Management.",
  note: "Historical research allocation published by Artemis Capital Management. It is not a verified current fund holding, not Artemis's implementation, and not a recommendation.",
  weights: { equity: 24, treasury: 18, long_vol: 21, trend: 18, gold: 19 } as Record<string, number>
};

export const SLEEVE_DOCS: Record<string, { name: string; purpose: string; exposure: string; benchmarks: string; costs: string; risks: string; proxyQuality: string }> = {
  equity: {
    name: "U.S. equities", purpose: "Growth asset; compounds in Serpent regimes.", exposure: "Real growth, profits, falling discount rates.",
    benchmarks: "Fama-French U.S. market portfolio (all NYSE, AMEX, NASDAQ common stocks, value-weighted), total return, July 1926 onward.",
    costs: "Index-fund costs are small; none charged by default.", risks: "Deep drawdowns in deflationary and inflationary disruptions.", proxyQuality: "Observed total return of the whole market."
  },
  treasury: {
    name: "U.S. Treasury bonds", purpose: "Hedge against deflationary busts.", exposure: "Falling nominal rates and deflation; loses to inflation.",
    benchmarks: "Derived from the 10-year constant-maturity yield (FRED GS10), April 1953 onward: a par bond bought each month and repriced a month later.",
    costs: "None charged by default.", risks: "Real losses in inflationary Hawk regimes.", proxyQuality: "Derived: a formula on published yields, not a traded index."
  },
  long_vol: {
    name: "Active long volatility", purpose: "Convex hedge that pays in crashes and volatility spikes.", exposure: "Equity tail moves and rising implied volatility.",
    benchmarks: "Synthetic: monthly one-month 5% out-of-the-money S&P-style puts on the U.S. market with Treasury-bill collateral, priced with Black-Scholes at VIX (from 1990) or 1.2× trailing realized volatility. Investable long-volatility indices (for example the Cboe Eurekahedge Long Volatility index) are licensed and not ingested.",
    costs: "5% of premium as bid-ask by default; premium decay is the main cost.", risks: "Steady losses in calm periods; model ignores intra-month monetization, term structure and the skill of active managers.", proxyQuality: "Synthetic model. It is not an observed strategy return."
  },
  trend: {
    name: "Commodity trend following", purpose: "Profits from sustained price moves in either direction, notably inflationary shocks.", exposure: "Persistent commodity trends; collateral earns the bill rate.",
    benchmarks: "Default: AQR time-series momentum, commodities (published research factor, 1985–2024, gross of fees) plus bill collateral. Alternative: our synthetic spot-signal reconstruction on World Bank prices from 1961.",
    costs: "AQR factor is gross of fees; synthetic charges 10 bps per unit of turnover.", risks: "Whipsaw losses in trendless markets.", proxyQuality: "Published research factor (restricted licence) or synthetic spot reconstruction that omits roll yield."
  },
  gold: {
    name: "Physical gold", purpose: "Store of value against currency debasement and inflationary disruption.", exposure: "Real rates, dollar, monetary instability.",
    benchmarks: "Derived from the World Bank monthly average gold price, 1960 onward. The price was fixed at about $35 under Bretton Woods until 1971.",
    costs: "Storage and insurance not charged by default.", risks: "Long real drawdowns (1980–2001).", proxyQuality: "Derived from monthly AVERAGE prices, which smooth volatility relative to month-end prices."
  }
};
