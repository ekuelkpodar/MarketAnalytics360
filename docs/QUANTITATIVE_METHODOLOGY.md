# Quantitative methodology

The statistical primitives are in `lib/research/stats.ts` and are unit-tested in `tests/research.test.ts`. Everything is deterministic. Random procedures take a seed and use the mulberry32 generator.

## Returns and real values

- Returns are in percent per month. Annualized means of monthly returns multiply by 12 (regime matrix). Compound growth rates use the geometric chain (backtests, periods).
- **Real values** divide a nominal wealth index by the CPI level (`realLevel`). They are never computed by summing "return minus inflation" month by month. A missing CPI month leaves a gap: the chain does not break and is not filled.
- `wealthIndex` stops at a missing return; it does not carry a value forward.

## Regime matrix (`regimeStats`)

For each series × regime:

- `relativeMean`: mean over regime months of (series return − market return) × 12, in points a year. Also reported: median, standard deviation, absolute nominal mean, real mean (return minus monthly CPI inflation, × 12) and the market's own mean.
- **Standard errors** are Newey–West with 6 lags, because regime months arrive in runs, and they give a 95% interval and a two-sided p-value.
- **Episodes**: the number of separate runs of regime months. Fewer than 2 episodes or 24 months gives `insufficient`.
- **Multiple testing**: Benjamini–Hochberg at q = 0.10 across *all* tested cells together. Only cells passing it are called positive or negative; strong also needs at least 5 points a year.

## Factor regressions (`exposures`)

OLS of monthly excess returns on six factors: market excess return, change in annual inflation, change in the 10-year yield, change in the Baa–Aaa spread, oil return and IP growth. The full diagnostic set:

- HAC (Newey–West) standard errors, 95% intervals and p-values, with BH control across all coefficients of all series.
- R² and **out-of-sample R²** for 2000 onward, from a model fitted on data before 2000.
- Coefficients estimated separately on each half of the sample (stability).
- Variance inflation factors (collinearity).
- Residual first-order autocorrelation, skewness and excess kurtosis.

## Classification thresholds

Bands and percentiles in the regime rules use only data before each month (an expanding window). Hysteresis is described in `REGIME_DETECTION.md`.

## Hidden Markov model (`hmm.ts`)

2-state Gaussian HMM, Baum–Welch (EM), 60 iterations, from a fixed initialization (a calm state at 0.7σ and a turbulent state at 1.6σ of the sample). It is refitted every 12 months on an expanding window of at least 240 months. The filtered probabilities use only data up to each month. The labels are fixed so that state 1 is the higher-variance state.

## Portfolio optimizers (`portfolio.ts`)

- Inverse volatility (the "risk parity" benchmark) on a 60-month lookback.
- **Minimum variance** and **maximum diversification**: long-only, fully invested, solved by projected gradient descent onto the simplex, on a 60-month sample covariance. No shrinkage, so results are noisy; this is disclosed.

## Simulation (`simulate.ts`)

- **Stationary block bootstrap** of joint monthly rows (sleeve returns, inflation and bill rate together, so cross-correlations and inflation linkage are kept). The mean block length is configurable (default 12).
- **Regime bootstrap**: a Markov chain over growth-inflation regimes, with empirical transition counts, drawing months from each regime's pool.
- **Student-t** (ν = 4) with the historical means, volatilities and correlation (Cholesky). Inflation and bills come from a bootstrapped history row.
- The main method runs with the requested number of paths; alternatives (blocks 6/12/36, regime, Student-t) run with up to 500 paths each, so the spread across methods is visible.
- Output: terminal real wealth percentiles, median real CAGR, depletion probability (wealth ≤ 0 under withdrawals), drawdown and time underwater distributions, expected shortfall of terminal wealth, and a yearly fan.
- Limits: 100 years, 2,000 paths, and 1.2 million path-months per request.

## What is not done

No Bayesian shrinkage, no regime-switching regressions, no bootstrap confidence intervals on matrix cells (Newey–West only), no Deflated Sharpe ratio. See `IMPLEMENTATION_ROADMAP.md`.
