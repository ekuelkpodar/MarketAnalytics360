# Industry–regime mapping

The app's 93 industries are business categories, while long return histories exist for stock-market portfolios. `data/taxonomy/industry_ff49.json` (version `ff49-2026.12-1`) maps each industry to one or more of the **Fama-French 49 industry portfolios** (SIC-based, value-weighted, monthly since 1926-07).

## Mapping record

`{ industryId, portfolios[], fit, confidence, tags[], rationale, period, coverage, overlapGroup? }`

- **fit**: `exact` (3: the portfolio is the industry), `partial` (48: the portfolio contains the industry plus other businesses), `proxy` (37: the nearest listed-company exposure, clearly different), or `unavailable` (5: renewable energy, art and auction, executive and legislative offices, legal services, nanotechnology). Unavailable industries get **no statistics**, only gray cells.
- **Many-to-many.** An industry can map to several portfolios, which are combined with equal weights, month by month, only when all are present. A portfolio can serve several industries.
- **overlapGroup** marks industries that share the same portfolio or portfolios (groups: paper, packaging, publishing, toys, medeq, refining). For example, *Packaging* and *Packaging and Containers* both map to Boxes. Their results are identical evidence, not independent confirmation, and the UI says so.
- **tags** feed the structural hypotheses (below). They are never mixed into the estimates.

## Three kinds of performance, kept apart

1. **Investment performance**: stock returns of the mapped portfolio. This is the only one estimated in this release.
2. **Economic performance** (output, employment through regimes): not available as long monthly history for these categories. Shown as *not measured*.
3. **Fundamental performance** (margins, cash flow): no company fundamentals are ingested. Shown as *not measured*.

## Exposure dimensions: hypotheses versus estimates

`data/regimes/exposure_tags.json` defines 21 exposure dimensions (inflation, rates, credit, oil, consumer demand, capex cycle, regulation, and others) and 25 structural tags. Each tag carries a sign per dimension and a written rationale. For an industry, the tags combine into **hypotheses** labeled *hypothetical* ("expected to benefit / suffer"). Conflicting signs give "mixed", never a sum.

**Estimates** come only from data (labeled *estimated*):
- **Regime matrix**: relative return in each regime (`QUANTITATIVE_METHODOLOGY.md`).
- **Factor sensitivities**: OLS of monthly portfolio excess returns on market excess return, change in annual inflation, change in the 10-year yield, change in the Baa–Aaa spread, oil return and industrial-production growth. The regression uses HAC standard errors, VIF, a first-half/second-half split and an out-of-sample R² from 2000.

The UI shows hypotheses and estimates side by side, so disagreements are visible.

## Matrix classes

`strong_positive`, `positive`, `neutral` (not distinguishable from the market), `negative`, `strong_negative`, `insufficient` (fewer than 24 months or fewer than 2 separate episodes). Positive and negative require passing Benjamini–Hochberg false-discovery control at 10% across **every** tested cell (about 3,000). Strong adds a size of at least 5 points a year. On live data, strict control leaves most cells neutral: 2 strong positive, 1 strong negative, 448 insufficient. That is an honest result: with 100 years of monthly data and dozens of regimes, few industry-regime differences are distinguishable from noise once they are tested together.

## Resilience score

Percentile ranks (0–100, ties at mid-rank) across mapped series on six measured components: inflation, rates, credit, recession, drawdown and cross-regime diversification. The composite is the weighted mean, with user-adjustable weights. An industry missing any weighted component gets **no score**, never a partial one. Four further components (demand, operating, supply chain, geopolitical) are listed as *not measured* with the reason.
