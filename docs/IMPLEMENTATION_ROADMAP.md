# Regime & Dragon research: implementation roadmap

Status as of 2026-12-16.

## Built

- **Data**: `history` job (FRED long series, Fama-French 49 industries and factors, AQR time-series momentum, Cboe VIX, World Bank commodities back to 1960), with registry entries, weekly refresh and per-dataset failure isolation.
- **Taxonomy**: 33 regimes with full fields; 6 eras (5 Artemis periods plus an unlabeled 2020–now); 25 dated events.
- **Engines** (`lib/research/`):
  - Level 1 rules for growth-inflation (momentum, neutral band, hysteresis, publication lag), monetary, credit, volatility, secular Hawk–Serpent, and 11 flag overlays.
  - Level 2 HMM, real-time and filtered.
  - Level 4 transition tables.
  - Country regimes for 63 economies.
- **Industry research**: mapping of the 93 industries to the FF49 portfolios (fit labels, overlaps), a regime matrix with Newey–West and BH, factor regressions with full diagnostics, structural hypotheses, and resilience scores with adjustable weights.
- **Portfolio lab**:
  - Six sleeves with provenance; the published reference kept separate from the reconstruction.
  - 10 benchmarks plus the user's portfolio, with costs, leverage financing, volatility targeting and 4 rebalance frequencies.
  - Minimum-variance and maximum-diversification optimizers.
  - Marginal sleeve contribution (not CWARP).
  - By-regime returns and rolling correlations.
  - A 1–100 year simulator using block, regime and Student-t methods.
- **Pages**: `/regimes`, `/regimes/history`, `/industries/regimes`, `/dragon`, `/research`; regime panels on the industry profile and the country view; navigation from the global dashboard and the world view.
- **APIs**: `/api/regimes`, `/api/regimes/countries`, `/api/regimes/definitions`, `/api/industries/regime-matrix` (JSON/CSV), `/api/industries/[id]/regimes`, `/api/dragon`, `POST /api/portfolio/backtest`, `POST /api/portfolio/simulate`, `/api/research/evidence`. All typed and validated; the POST routes are rate-limited.
- **AI**: research mode on `/api/ai` (`research: true`). Answers use only the numbered evidence built from these engines, return 422 when there is none, and follow rules against inventing numbers.

## Mapping to the requested routes

| Requested | Implemented as |
|---|---|
| /regimes, /regimes/history, /research | as named |
| /regimes/transitions, /regimes/compare | sections of `/regimes` (transition matrix, durations, country comparison table, map and scatter) |
| /industries/regimes, /industries/resilience | `/industries/regimes` (matrix plus resilience ranking) |
| /dragon, /dragon/sleeves, /dragon/history | `/dragon` (sleeve docs; history via backtests) and `/regimes/history` (eras with returns) |
| /portfolio/lab, /portfolio/backtest, /portfolio/risk | `/dragon` builder, simulator and risk metrics; the platform's existing `/risk` page |
| /volatility, /trend | sleeve sections of `/dragon`; volatility regime on `/regimes` |
| /systemic-risk | the existing `/risk`, `/links` and `/scenarios` pages; liquidity-crisis flags on `/regimes` |

## Not built yet (in priority order)

1. **Point-in-time vintages** in the regime engine, using ALFRED for the series the keyed `fred` job covers.
2. **JST Macrohistory adapter** (`.dta` reader) for 1870-onward country histories, plus Shiller and the Bank of England millennium dataset.
3. **Licensed trend and long-volatility indices**, to replace or check the synthetic sleeves.
4. **Scenario lab extensions**: regime-conditioned shocks (for example, "1970s inflation with today's weights") on the simulator and the input–output model.
5. **Regime-conditioned network propagation** (see `NETWORK_PROPAGATION.md`).
6. **Optimization lab extensions**: covariance shrinkage, CVaR and drawdown-constrained optimizers, walk-forward evaluation, Deflated Sharpe.
7. **Ensemble regime model**, only if it validates out of sample.
8. **Economic and fundamental industry performance** (long industry output and employment histories; company fundamentals).
9. **User uploads** of custom return series, with validation and labeling.
10. **Persisted research runs**: a migration for saved portfolios and simulation results. No new tables were needed in this release: the history is stored in the existing `series`/`observations` tables and computations are cached in memory for an hour.
