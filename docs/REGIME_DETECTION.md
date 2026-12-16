# Regime detection

Code: `lib/research/regimes.ts` (rules), `lib/research/hmm.ts` (statistical), `lib/research/transitions.ts` (transitions), served by `lib/server/research.ts`. Model version `regime-rules-1.0`.

## Level 1: transparent rules (implemented)

Each monthly call is a `Call` object: `{ month, dimension, regime, confidence, inputs[], thresholds, rationale }`. `inputs` lists every value used with its own month and unit. `thresholds` states the rule. `rationale` is a sentence built from the numbers. `confidence` is `clear`, `borderline` (within a stated distance of a threshold, or held by hysteresis) or `insufficient`.

| Dimension | U.S. inputs | Rule |
|---|---|---|
| Growth–inflation | INDPRO y/y, CPIAUCNS y/y | Momentum over `horizon` months; neutral band = `band` × σ of momentum before the month; hysteresis keeps the previous call inside the band; at least `minHistory` (60) months of momentum history first. |
| Monetary | FEDFUNDS (from 1954), TB3MS before | Tightening if the rate is more than 0.5 points higher than 12 months earlier; easing if more than 0.5 lower; otherwise on hold. |
| Credit | Baa − Aaa spread (U.S.); BIS credit-to-GDP elsewhere | U.S.: contraction if the spread is 0.25 points wider than a year earlier or above its 80th percentile to date; expansion if 0.25 narrower and below its median. Elsewhere: ±3 points of GDP in a year. |
| Volatility | Realized volatility of the U.S. market over the trailing 6 months; ECB CISS stress elsewhere | Percentile against the history to date. Compression is entered below the 25th percentile and left above the 40th; expansion is entered above the 75th and left below the 60th. |
| Secular | Real equity total return, inflation, real bond return over 120 months | See `REGIME_TAXONOMY.md`. |
| Flags | as listed | recession (NBER USREC); persistent high inflation (12 months above 5%); hyperinflation (above 500%); financial repression (real policy rate below −2 with inflation above 3%); inflationary expansion (inflation above 4% and growth above its historical median); debt deflation; liquidity crisis (spread +1.5 in 6 months or CISS above 0.4); depression (industrial production more than 25% below its 5-year peak, held until within 10%); bubble collapse (real equity more than 40% below peak, held until within 20%); speculative bubble (5-year real equity CAGR above 18%, held until below 12%); commodity supply shock (real oil up more than 50% y/y, held until below 20%). |

**Options** (`?horizon=1..24&band=0..2&lag=0..6` on `/api/regimes`): `lag` shifts every input by a publication delay, so a month's call uses only data that would have been published by then. The page reports how many calls change across bands 0, 0.25, 0.5 and 1 (`stability.sensitivity`) and the monthly switch rate.

**Latest call.** Sources end in different months, so each dimension's latest call carries its own month. The report never blends a September input with a November input into one "current" call.

## Level 2: statistical model (implemented as a cross-check)

A 2-state Gaussian hidden Markov model on monthly U.S. market excess returns. It is fitted by Baum–Welch, and state 1 is the higher-volatility state. It is **refitted each year on data available at the time** (expanding window, minimum 240 months), and the app shows **filtered** probabilities P(state | data up to t), never smoothed ones. A test (`tests/research.test.ts › HMM`) checks that changing future data does not change past probabilities. On live data the turbulent state agrees with the rule-based volatility-expansion call in about 83% of months. The HMM is not used to make calls, and it is not validated as a forecast.

## Level 3: ensemble (not implemented)

An ensemble would only be justified if it beat the components out of sample. That has not been tested, so no ensemble call is published.

## Level 4: transitions (implemented)

`transitionTable` counts month-to-month transitions between the four quadrants. It reports empirical probabilities, spell counts and median/mean durations, and `expectedPersistence` gives the implied expected spell length. **The table describes the past; it is not a forecast.** Transitions out of `unknown` are not counted. An explicit `unknown` state is kept wherever inputs are missing or history is too short.

## Point-in-time status

- Bands, percentiles and HMM fits use only data before each month: there is no look-ahead in the *method*.
- The *data* are values as now published. FRED's keyless CSV returns current vintages, so historical revisions are not replayed, and the evidence status is "retrospective". The keyed `fred` job keeps ALFRED vintages for the series it covers; wiring those into the regime engine is listed in `IMPLEMENTATION_ROADMAP.md`.
- Event dates in `history.json` are hindsight labels and are marked as such in the UI.

## Countries

`getCountryRegimes` applies the same rules to every economy with monthly BIS CPI and OECD industrial production (or OECD CLI as a fallback growth input), BIS policy rates (euro members fall back to the euro area rate), BIS credit-to-GDP, the ECB CISS stress index, and OECD share prices. Inputs older than 6 months mark the call *stale*, and missing inputs are listed. On live data, 63 economies are classified. The rest show "not classified" with the reason.
