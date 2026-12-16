# Model validation

What has been checked, how, and what has not.

## Automated tests

| Suite | Count | What it checks |
|---|---|---|
| `tests/research.test.ts` (Vitest) | 44 | Statistics (quantiles, Newey–West, BH, OLS/HAC, VIF), panels, regime rules (all four quadrants on constructed data, minimum history, band stability, hysteresis, missing data stays unknown, publication lag shifts calls), monetary and volatility rules, persistent inflation, secular rules, taxonomy completeness (≥ 30 regimes), per-dimension latest calls, transitions, HMM (state separation; **no look-ahead**: changing future data leaves past filtered probabilities unchanged), sleeves, backtest arithmetic, costs, leverage financing, volatility targeting, drawdowns, minimum variance, determinism, simulation seeds/depletion/limits, industry mapping (93 industries, overlaps, combined returns with missing data), regime-cell classes, hypothesis conflicts, composite score with a missing component |
| Other Vitest suites | 129 | The rest of the platform |
| `pipeline/tests/test_history.py` (pytest) | 6 | FRED, French (industries and factors), AQR and VIX parsers; a job run where AQR fails and the rest still loads |
| Other pytest | 91 | The rest of the pipeline |
| `e2e/smoke.spec.ts` (Playwright) | 12 | Every page with and without a database; the regime pages, matrix, CSV, Dragon lab (backtest and simulation submit), research library, and API input validation |

## Checks on live data

- **Band sensitivity.** The share of calls that change between bands 0, 0.25, 0.5 and 1 is reported on `/regimes`. At the default band the monthly switch rate is about 5.8%.
- **Rule vs statistical model.** The HMM turbulent state agrees with the rule-based volatility call in about 83% of months.
- **Secular rule sanity.** Data-derived secular calls were compared with Artemis's published periods (1929–46 Hawk, 1964–83 Hawk, the others Serpent) on `/regimes/history`. The comparison led to one rule fix: inflation is now tested before deflation, because a deep real drawdown during high inflation (1974–82) had been misread as deflationary.
- **Real values with gaps.** A missing CPI month (October 2025) once produced a false "bubble collapse"; real levels now divide nominal wealth by the CPI level and skip gaps. There is a regression test.
- **Factor model holdout.** Out-of-sample R² from 2000 is reported per series (for example, utilities 0.24 against in-sample 0.40).

## Not validated

- **Regime calls as forecasts.** Calls describe the present from recent data. Transition probabilities describe the past. Neither is tested as a predictor of future returns.
- **Point-in-time data.** Values are as now published. Real-time vintages exist for some FRED series via ALFRED but are not yet used by the regime engine.
- **Synthetic sleeves** (long vol and the optional synthetic trend) have not been checked against licensed manager or futures indices, because none is connected.
- **Regime tilt strategy.** It is hand-specified and not optimized, and its out-of-sample performance is not established; it is labeled *experimental*.
- **Ensemble (Level 3).** Not built, because no validation showed it would add value.
