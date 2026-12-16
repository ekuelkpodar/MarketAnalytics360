# Data limitations

Read this before drawing conclusions from the regime, industry and portfolio research pages.

1. **U.S.-centric history.** Long monthly market history (1926 onward) is U.S. only. The U.S. was the 20th century's most successful market, so its history flatters equities (survivorship at the country level). Other countries' regimes start in the 1950s–2000s, depending on BIS/OECD coverage.
2. **Values as now published.** Revisions are not replayed for the history sources, so a "1975 call" uses 1975 data as revised since then. The method has no look-ahead; the data do.
3. **Hindsight event labels.** Dates of crises, wars and policy programmes in `history.json` are chosen after the fact. They are useful for study, not as signals.
4. **Industry ≠ portfolio.** Industry returns are stock portfolios of listed U.S. companies, classified by SIC. 37 of 93 industries use a *proxy* and 5 have no adequate series at all. Private companies, foreign competitors and the economic (output, employment) side of an industry are not represented.
5. **Synthetic sleeves.** Long volatility is a model (Black–Scholes puts with assumed skew and costs); the synthetic trend option uses spot prices without roll yield. Neither is an observed return. AQR's trend factor is observed research data but gross of fees.
6. **Derived sleeves.** The Treasury sleeve is a formula on the 10-year yield. Gold uses World Bank monthly *average* prices, which understate volatility and drawdowns.
7. **Short overlapping windows.** The default Dragon comparison covers 1990–2026: about 36 years, with one secular inflation episode (2021–23) and no 1970s. Results over this window say little about a 1970s-style Hawk regime.
8. **Few independent episodes.** A regime can have hundreds of months but only a handful of separate episodes. The matrix requires at least 2 episodes; even then, inference is weak, which is why most cells are "no significant difference".
9. **Monthly data.** Crashes inside a month (October 1987, March 2020) are partly smoothed away. Long-vol sleeves in reality monetize intra-month.
10. **Missing gaps.** Some series have missing months (for example, U.S. CPI for October 2025). Gaps are left as gaps: calls and real values for affected months are unknown or skip that month, and are never filled.
11. **Licensing.** AQR data are used inside calculations only and are not downloadable through the API. Fama-French and Cboe data are used under research terms with attribution.
12. **Not advice.** All portfolio outputs are simulations. There is no live trading and no brokerage connection.
