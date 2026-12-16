# Portfolio backtesting

Code: `lib/research/portfolio.ts` (`backtest`, `computeMetrics`, optimizers), `lib/server/research.ts` (`runPortfolios`, `referenceSpecs`). API: `GET /api/dragon`, `POST /api/portfolio/backtest`, `POST /api/portfolio/simulate`. UI: `/dragon`.

## Specification

```ts
PortfolioSpec {
  id, label, kind: "published-reference" | "reconstruction" | "benchmark" | "user" | "experimental",
  rule: "fixed" | "equal" | "inverse_vol" | "min_variance" | "max_diversification" | "regime_tilt",
  weights: Record<sleeve, %>, rebalance: "monthly" | "quarterly" | "annual" | "none",
  leverage, volTarget?, maxLeverage?, tilts?
}
CostSpec { tradingBps (default 10), financingSpreadBps (default 50) }
```

Sleeves: `equity`, `treasury`, `long_vol`, `trend`, `gold`, `cash` (see `DRAGON_RESEARCH.md`).

## Mechanics, each month

1. On a rebalance month, set the target weights (fixed, equal, or from the rule using only the past 60 months). Turnover = Σ|target − held|; the first purchase is not charged.
2. Gross return = Σ held weight × sleeve return. Unallocated capital earns the bill rate.
3. Leverage L: constant, or with a volatility target, target ÷ realized volatility of the unlevered portfolio over the **previous** 36 months (at least 24 needed), capped at `maxLeverage`.
4. Net return = L × gross − (L − 1) × (bill + financing spread) − turnover × L × trading cost.
5. Weights drift with returns until the next rebalance.

**Regime tilts** (experimental) add hand-set percentage-point tilts to the base weights according to **last month's** growth-inflation call, computed with a one-month publication delay. The tilt sizes were set before testing and were not fitted, which is stated in the warnings.

## Fair comparison

`runPortfolios` finds the longest run of months in which every sleeve used by any portfolio, and the bill rate, has data. If any dynamic rule needs a 60-month lookback, *every* portfolio starts after that lookback. All portfolios use the same costs. The window must be at least 6 years. CPI is not needed for the window; real metrics use the last month with a CPI value.

## Benchmarks

`dragon` (reference weights, cash-funded), `dragon_vt` (10% volatility target, ≤ 2×), `equity`, `sixty_forty`, `permanent` (25% each of equity, Treasury, cash and gold, rebalanced annually), `equal`, `risk_parity` (inverse volatility), `min_variance`, `max_div`, `regime_tilt`, plus the user's portfolio. Average leverage is shown beside every result and highlighted above 1.

## Metrics

CAGR; real CAGR; annualized volatility; Sharpe (excess over bills); Sortino; maximum drawdown (nominal and real); worst 12 months; expected shortfall (mean of worst 5% of months); longest underwater spell; months to recover from the maximum drawdown (null if not recovered); share of positive months; average leverage; turnover a year. Return and risk contribution by sleeve. Marginal sleeve contribution (see `DRAGON_RESEARCH.md`; this is not CWARP). Rolling 36-month correlation of each sleeve with equities. Sleeve returns by growth-inflation regime.

## Validation of inputs

The backtest API uses zod. Weights may name only known sleeves, each 0–100, and must sum to 100. Leverage is 0.5–3, the volatility target 2–30%, costs are bounded, and months match `YYYY-MM`. Requests are limited to 30 a minute per IP for backtests and 10 a minute for simulations. Simulation size is capped (`SIM_LIMITS`).

## Tests

`tests/research.test.ts` checks compounding, drift and rebalancing, turnover cost, leverage financing (a 1.5× portfolio with 1% bills and a 50 bp spread pays 0.65% a year), volatility targeting, drawdowns, minimum-variance weights, determinism, simulation seeds, depletion and limits.
