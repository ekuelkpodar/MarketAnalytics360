# Regime taxonomy

The machine-readable taxonomy is `data/regimes/taxonomy.json` (version `2026.12-1`), served at `GET /api/regimes/definitions` and browsable at `/research`. It holds **33 regimes**. Each has:

`id`, `name`, `family`, `parent`, `definition`, `indicators`, `examples`, `entry`, `exit`, `frequency`, `detection`, `detectionMethod`, `confidenceMethod`, `references`.

`detection` says how a regime can be recognized:

- `rule:<dimension>`: a Level 1 rule in `lib/research/regimes.ts` calls it month by month from data.
- `rule:flag`: a rule flags it as an overlay. Flags can coexist with any quadrant.
- `event-label`: recognized only through the dated events in `data/regimes/history.json` (for example, quantitative easing or war). These are hindsight labels, not detections.
- `not-modeled`: defined, but not detected or labeled in this release (demographic stagnation).

## Families

| Family | Regimes |
|---|---|
| Secular (Hawk–Serpent) | secular_expansion (Serpent), hawk_deflationary, hawk_inflationary, secular_transition |
| Growth–inflation | goldilocks, reflation, stagflation, disinflationary_slowdown, productivity_boom, inflationary_expansion |
| Contraction | recession, depression, debt_deflation |
| Inflation | persistent_high_inflation, hyperinflation |
| Monetary | monetary_easing, monetary_tightening, quantitative_easing, quantitative_tightening, financial_repression |
| Credit | credit_expansion, credit_contraction, liquidity_crisis, banking_crisis, sovereign_debt_crisis |
| Volatility | volatility_compression, volatility_expansion |
| Market | speculative_bubble, bubble_collapse |
| Real shocks | commodity_supply_shock, war_geopolitical |
| Structural | technological_disruption, demographic_stagnation |

## Hawk–Serpent secular framework

These labels follow Cole (2020). In this app they are **derived from data**, not hardcoded by date (`secularSeries`). The rules look back over the past 120 months:

- **Hawk (inflationary)**, checked first: inflation above 5% a year, or above 4% with negative real bond returns.
- **Hawk (deflationary)**: inflation below 1% a year and negative real equity returns, or a real equity drawdown deeper than 50%.
- **Serpent**: real equity return above 5% a year and inflation below 4%.
- Otherwise **transition / uncertain**. Months within 1 point of a threshold are marked borderline.

Artemis's own published periods (1929–1946, 1947–1963, 1964–1983, 1984–2007, 2008–2019) are kept separately as *research labels* in `history.json`. `/regimes/history` shows them beside our data-derived calls, so the two can be compared without being merged. Since 2020 the period has no label; we do not assign one on Artemis's behalf.

## Growth–inflation quadrant

Growth and inflation are measured as **momentum**: the change in year-on-year growth (U.S.: industrial production) and in year-on-year CPI inflation over a horizon (default 6 months). The four quadrants:

| | Inflation momentum up | Inflation momentum down |
|---|---|---|
| **Growth momentum up** | Reflationary recovery | Goldilocks |
| **Growth momentum down** | Stagflation | Disinflationary slowdown |

A neutral band of ± `band` × the standard deviation of momentum *before* that month (default 0.25) prevents flicker. While either momentum is inside its band, the previous call is kept and marked *borderline*. Every threshold is computed from data before the month it is used in.

**Stagflation here means stagflationary momentum** (growth slowing while inflation accelerates). It does not require high inflation levels. The level-based overlays (`persistent_high_inflation`, `inflationary_expansion`) show when levels are also high.
