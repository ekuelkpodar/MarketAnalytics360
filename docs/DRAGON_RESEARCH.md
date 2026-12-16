# Dragon-inspired portfolio research

MarketAnalytics360 is **not affiliated with Artemis Capital Management**. This module implements, independently, a published research idea. It does not replicate any proprietary strategy, fund or index. Every result is a simulation on historical data and is labeled as such. Nothing here is investment advice.

## The idea, as published

Christopher Cole's *The Allegory of the Hawk and Serpent: How to Grow and Protect Wealth for 100 Years* (Artemis Capital Management, 2020) argues:

- Over a century, markets move between long **Serpent** regimes (growth, falling or stable inflation, rising asset prices) and **Hawk** regimes (deflationary busts such as 1929–1946, or inflationary disruptions such as 1964–1983).
- Portfolios built for one regime (60/40, equity-heavy, risk parity on bonds and stocks) suffer badly in the other.
- A mix of growth assets (equities, bonds) and "anti-fragile" assets (long volatility, commodity trend, gold) that are paid in different regimes produced, in the paper's own historical study, a smoother path of wealth over about 90 years.

The paper published a reference allocation, which this app shows as a **published reference** and never as a current fund holding:

| Sleeve | Weight |
|---|---|
| U.S. equities | 24% |
| Treasury bonds | 18% |
| Long volatility | 21% |
| Commodity trend | 18% |
| Gold | 19% |

## Three things kept apart

1. **Published reference** (`DRAGON_REFERENCE` in `lib/research/sleeves.ts`): the weights and citation above. Labeled *observed*, because the weights are as published.
2. **Our reconstruction** (`dragon` and `dragon_vt` in `referenceSpecs()`): the same weights applied to the sleeves we can build from public data. Labeled *reconstruction*. Its numbers are not Artemis's numbers and are not expected to match them, because our sleeves differ (see below).
3. **User portfolios** (`POST /api/portfolio/backtest`): any weights a user enters, labeled *hypothetical*.

## Sleeves, and how close each one is

| Sleeve | Our series | Provenance | Gap to the real thing |
|---|---|---|---|
| Equities | Fama-French U.S. market (mkt_rf + rf), 1926-07 on | observed | Close: total return of the whole U.S. market. U.S.-only history has survivorship bias at the country level. |
| Treasuries | Par bond priced from FRED GS10 each month, 1953-04 on | derived | A formula on yields, not a traded index; ignores convexity beyond the duration approximation used and bid-ask. |
| Long volatility | Bills + one-month 95% puts on 1× notional, Black-Scholes priced at VIX × 1.15 skew (1990 on) or 1.2 × trailing realized volatility (before), 5% of premium as cost | **synthetic** | Large. Real long-vol managers monetize intra-month, trade term structure and dispersion, and differ widely. Spot VIX is used only as the volatility input, never as a return. |
| Commodity trend | Default: AQR time-series momentum factor for commodities (Moskowitz, Ooi and Pedersen 2012) plus bills, 1985 on. Option: our synthetic spot-signal trend model on World Bank prices, 1960s on | published research / **synthetic** | AQR's series is gross of fees and is AQR's construction. The synthetic model uses spot prices, which omit futures roll yield: never read it as a futures return. |
| Gold | Month-on-month change of the World Bank monthly average gold price, 1960 on | derived | Monthly averages smooth volatility; fixed near $35 until 1971; no storage cost. |
| Cash | Fama-French one-month bill | observed | — |

Because the long-volatility sleeve is synthetic and its premium cost dominates its return, the reconstruction's long-vol contribution should be read as an assumption-driven estimate. The lab exposes the put strike, notional and spread so users can see how much the result depends on them.

## Metrics

Every portfolio is run over **the same months, with the same costs**: CAGR, real CAGR, volatility, Sharpe, Sortino, maximum drawdown (nominal and real), worst 12 months, expected shortfall (average of the worst 5% of months), longest time underwater, recovery time, average leverage and turnover. See `PORTFOLIO_BACKTESTING.md`.

**CWARP.** Artemis has described a metric called CWARP (cost-of-capital weighted adjusted risk premium). We have not verified its exact published definition, so we do **not** compute anything named CWARP. Instead the lab shows our own **marginal sleeve contribution**: the portfolio minus the same portfolio without that sleeve (other weights scaled up), on CAGR, real CAGR, volatility, drawdown, worst 12 months and Sharpe. It answers a similar question ("does adding this sleeve improve the whole?") with a definition we can state exactly.

## What the reconstruction showed (live data, 1990-01 to 2026-05, default settings)

Shown so the docs carry real numbers; the app recomputes them on every data refresh.

| Portfolio | CAGR | Volatility | Max drawdown |
|---|---|---|---|
| Dragon-inspired (cash-funded) | 6.5% | 4.7% | −10.4% |
| Dragon-inspired, 10% vol target (avg leverage 1.9×) | 9.3% | 8.8% | −20.4% |
| 100% U.S. equities | 11.1% | 15.2% | −50.3% |
| 60/40 | 8.9% | 9.4% | −28.4% |
| Permanent Portfolio | 7.0% | 5.1% | −12.1% |

The marginal-contribution table shows the synthetic long-vol sleeve *lowering* CAGR by about 2.9 points a year while reducing drawdown by about 4.8 points: on our assumptions, the insurance is expensive. That is a finding about our synthetic sleeve, not about any real long-volatility manager.

## Limits

- Data are values as now published; old revisions are not replayed for these sources. The evidence status is "retrospective simulation".
- Our window starts in 1990 with the default AQR trend sleeve (1985) and VIX-based long vol (1990); the synthetic trend option extends to the 1960s. The paper's 1928 start cannot be reproduced with public data for long vol and trend.
- No live trading, broker connection or order generation exists or is planned.
