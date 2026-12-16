# Historical data sources

Loaded by the `history` job (`pipeline/m360/sources/history.py`, `m360 ingest history`), weekly in `.github/workflows/refresh-data.yml`. Everything is stored in the existing `series` / `observations` tables with vintages (vintage basis `retrieved`). Every source is in `data/registry/sources.json` with its licence and redistribution status.

| Dataset id | Source | Series | Coverage on the live database (2026-12-16) | Redistribution |
|---|---|---|---|---|
| `fred-history` | FRED keyless CSV (`fredgraph.csv`) | CPIAUCNS, PPIACO (1913–), AAA, BAA, INDPRO (1919–), TB3MS (1934–), PAYEMS (1939–), WTISPLC (1946–), UNRATE (1948–), GS10 (1953-04–), FEDFUNDS (1954-07–), M2SL (1959–), USREC (1854–) | 13 series, 15,335 observations, to 2026-11 | Public domain or publisher terms per series |
| `ff-industry-49` | Kenneth R. French Data Library | 49 industry portfolios, value-weighted, monthly | 49 series, 56,128 observations, 1926-07 to 2026-10 | Free for research with attribution ("review") |
| `ff-factors` | Kenneth R. French Data Library | Mkt-RF, SMB, HML, RF | 4 series, 4,816 observations, 1926-07 to 2026-10 | As above |
| `aqr-tsmom` | AQR Capital Management data sets | Time-series momentum: all, commodities, equities, fixed income, currencies | 5 series, 2,485 observations, 1985-01 to 2026-05 | **Restricted**: used inside calculations only, never served raw |
| `cboe-vix` | Cboe | VIX month-end and month-average close | 2 series, 888 observations, 1990-01 to 2026-12 | Review |
| `wb-commodities` | World Bank Pink Sheet (the `history` job extends it back to 1960) | 71 commodity prices including gold | 71 series, 50,587 observations, 1960-01 to 2026-11 | CC BY 4.0 |

The regime engine also uses the country datasets already in the platform: BIS CPI, policy rates and credit; OECD industrial production, CLI and share prices; and ECB CISS.

## Rules followed

- Only open, keyless downloads. No scraping of restricted pages and no paywall bypass.
- Missing values (`.` in FRED, −99.99/−999 in French files) are skipped, never filled.
- Each dataset is fetched and stored on its own: if one source fails (for example, AQR moves its file), the others still load and the failure is recorded in `ingestion_runs`.
- Raw responses are saved (`raw_records`), so every value can be traced to the file it came from.

## Not connected (planned adapters)

- **Jordà–Schularick–Taylor Macrohistory** (macrohistory.net): published as a Stata `.dta` file, not CSV/xlsx. An adapter needs a `.dta` reader and is listed in the roadmap. It would extend country histories back to 1870.
- **Shiller** long equity, earnings and CPI history (1871–).
- **NBER Macrohistory** database.
- **Bank of England "A millennium of macroeconomic data"**.
- **Real futures-based trend indices** and **long-volatility manager indices**: the public ones are licensed. Until a licensed feed exists, the trend sleeve uses AQR's research factor (or our synthetic model) and long vol is synthetic.

## Fixtures

`pipeline/scripts/seed_fixture.py` seeds a test database with a **synthetic** long history (1950–2025, seeded generator; only the NBER recession dates are real) in the same layouts, so the end-to-end tests can exercise every research page. It refuses to run on a database that already holds observations.
