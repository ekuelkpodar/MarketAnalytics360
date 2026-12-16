# MarketAnalytics360

An industry and economy intelligence dashboard: 93 industry profiles, official U.S. statistics matched to each
profile through NAICS, a one-page global dashboard and written brief, a world view of about 215 economies, trade and bank-lending links between them, a country risk scan, what-if scenarios, and AI reports grounded in that data. Every figure on screen is labeled with what it is —
observed, derived, estimated, forecast, hypothetical, sample or AI-generated — and where data is missing the app says so instead of
filling the gap.

![Home page with the navigation sidebar](docs/screenshots/landing.png)

## Finding your way around

- **Sidebar.** Every page sits in one menu on the left, grouped by what it is for: *Start* (home, global
  dashboard, written brief), *Economies* (world view, connections, pressure points, what-if scenarios),
  *Regimes & markets* (economic regimes, regime history, industries × regimes, portfolio lab) and *Reference*
  (research library, data and coverage, the OS prototype). The page you are on is highlighted.
- **Search (⌘K or Ctrl+K).** Type part of a page name or a topic, such as "backtest", "trade" or "inflation", then
  press Enter. The search button at the top of the sidebar does the same.
- **Start here.** The home page lists six common questions, each linked to the page that answers it.
- **Phones and tablets.** The sidebar becomes a menu behind the button at the top right.
- **Every page starts the same way:** its section, a title, one paragraph on what it shows and where the
  figures come from, then any page actions such as printing or downloading.

![Start here: six questions, each linked to the page that answers it](docs/screenshots/home-start.png)

![Search any page from the keyboard](docs/screenshots/search.png)

<img src="docs/screenshots/mobile-menu.png" alt="The menu on a phone" width="300">

## What you get

**Industry console (bottom of the home page; start a demo session or sign in to open it).** Pick an industry to see its profile, value chain, indicators and risks. Seven of the 93
profiles have full detail; the rest show empty states for the sections not yet written.

![Industry console](docs/screenshots/console.png)

**Observed data.** Real U.S. employment, establishment and wage series from the Bureau of Labor Statistics,
shown for the NAICS categories mapped to the profile. Each category is marked as an exact, partial or proxy
match, and each value carries its source, refresh date and a stale-data warning when overdue.

![Observed BLS data for motor vehicle manufacturing](docs/screenshots/observed-bls.png)

**Census and BEA sections.** Below the BLS series the panel shows Census County Business Patterns
(establishments, mid-March employment, annual payroll) and BEA value added. A category that changed between
NAICS 2017 and 2022 shows an explanation instead of mismatched values, and a BEA industry that is broader
than the category is shown with a warning.

![Census and BEA sections](docs/screenshots/observed-census-bea.png)

> The figures in this last screenshot are **synthetic test values**, not Census or BEA data. Those two
> ingestion jobs need free API keys and have not yet been run against the live services.

**Suppliers and customers.** For each NAICS category of a profile, the largest inputs the industry buys and
the largest buyers of its product, from the U.S. Bureau of Economic Analysis input-output accounts (2017
benchmark, the latest detailed table). Shares are calculated here and labeled "Derived". A category is shown
only through BEA industries that equal it, add up to it, or (with a warning) contain it.

![Suppliers and customers of motor vehicle manufacturing](docs/screenshots/linkages.png)

**Global dashboard (`/overview`).** The state of the world economy on one page, worked out from the data on file:

- Headline numbers: the IMF's world growth and inflation for the year in progress, the middle policy rate,
  inflation rate and ten-year yield across economies, and the oil price.
- "How widespread is it?": the share of reporting economies where inflation is higher than a year earlier, the
  policy rate has been cut or raised, output fell, unemployment is rising, or the leading indicator is below trend.
- Each region's middle economy for growth, inflation, unemployment and the policy rate.
- Every economy placed by growth and inflation against its own ten-year average, with a count for each quarter
  of the chart and a table behind it.
- Central banks: each one's rate, latest move and what it did over the past twelve months. This comes from
  month-end rates, so the exact meeting date is not shown.

Medians and shares are labeled as calculated here; the world totals are the IMF's projections.

![Global dashboard](docs/screenshots/overview.png)

![Every economy against its own past](docs/screenshots/overview-cycle.png)

![Central banks](docs/screenshots/overview-central-banks.png)

**Written brief (`/brief`).** The same picture in plain sentences: the big numbers, how widespread each
development is, what central banks did, the regions, and the pressure checks. Every sentence is assembled by
fixed rules from figures on file; no language model is involved, and a sentence is left out when its figure is
missing. It prints, and downloads as text.

![Written brief](docs/screenshots/brief.png)

**Connections (`/links`).** How economies are tied together:

- The 40 largest declared goods flows drawn on a map, and for any economy its largest buyers and suppliers.
- Who relies on it: the economies that send the largest share of their exports to it, and those that buy the
  largest share of their imports from it. These come from each country's own declaration, so they exist even
  for an economy that does not report.
- Whose partners are few: every reporting economy ranked by how concentrated its buyers or suppliers are.
- Bank lending across the border: whose banks an economy owes, and where its own banks have lent (BIS). Only
  about thirty countries' banks report by partner and some pairs are withheld, and the page says so.

![The largest goods flows](docs/screenshots/links-world.png)

![Who relies on China](docs/screenshots/links-dependence.png)

![Bank lending to Türkiye](docs/screenshots/links-banks.png)

**Pressure points (`/risk`).** The country panel's eight rule-of-thumb checks for every economy with enough
figures on file, side by side, with the count a year earlier, filters by region and income group, and a CSV
download. It is a way to find countries worth a closer look, not a rating. A figure more than three years old
is shown but not judged.

![Pressure points by country](docs/screenshots/risk.png)

**World view (`/world`).** Country-level data for about 215 economies from eight publishers, none needing a key:

- Annual: growth, prices, labor, external accounts, public finances, people, energy and emissions, innovation,
  tariffs and governance (World Bank); estimates and five-year projections (IMF).
- Monthly and quarterly: consumer price inflation, quarterly GDP growth, unemployment, industrial production,
  leading indicators, policy rates, exchange rates, real house prices and private credit (BIS, OECD).
- Markets and debt: ten-year yields, three-month rates, the gap between them and share prices (OECD); debt
  service, credit to households, companies and government, and foreign banks' cross-border claims (BIS);
  reserves, external debt, remittances, services trade and tourism receipts (World Bank); a financial market
  stress index for the United States, the euro area, the United Kingdom, China and nine euro members (ECB).
- A second set of projections for growth, inflation and unemployment (OECD Economic Outlook).
- Goods trade by partner and product group for 169 reporting countries (World Bank WITS).
- Employment by industry for most countries (ILOSTAT) and value added by industry for Europe (Eurostat).

A map colors every economy by the chosen indicator, with the world and group totals above it. The same values
are available as tiles and as a table.

- "As known on": pick a date to see the values this app held then, leaving out later revisions.
- Narrow the page to a World Bank region or income group, or to a group you make yourself.
- Download the current view as CSV, print it or save it as PDF. Save views and a watchlist in the browser.
  The address bar holds the view, so it can be shared.

![World map: real GDP growth by economy](docs/screenshots/world-map.png)

Select an economy for the full picture. "Where things stand now" sets the latest monthly and quarterly
readings beside a year earlier and the ten-year average:

![Current conditions for Germany](docs/screenshots/world-conditions.png)

A scorecard places the economy among its peers (same World Bank income group), with the middle value and rank
calculated here:

![Germany beside its peers](docs/screenshots/world-scorecard.png)

Goods trade by partner and product group, as the country reported it:

![Germany's goods trade](docs/screenshots/world-trade.png)

Where people work and where output comes from, by broad industry:

![Germany by industry](docs/screenshots/world-industries.png)

The panel also holds every indicator with a trend line, the IMF's projections (dashed, labeled "Forecast"), a
growth-cycle position (derived, with the method shown), and a path down to the industry profiles in each
sector through NAICS and ISIC.

![Country panel for Germany](docs/screenshots/world-country.png)

Put any two indicators against each other. The correlation is calculated here and the text says plainly
that a pattern is not a cause.

![Income and life expectancy](docs/screenshots/world-scatter.png)

Compare up to five economies on one axis, as published or indexed to 100.

![Comparing economies](docs/screenshots/world-compare.png)

Further down the country panel:

- Pressure points: eight rule-of-thumb checks (thin reserves, short-term debt above reserves, large deficits,
  high inflation, high public debt, heavy debt service, fast credit growth) applied to the latest figures. Every
  check is listed with its line and the figure used. It is not a rating or a prediction, and the reserves
  checks are not applied to high-income economies.
- Two forecasters, same years: the IMF's and the OECD's projections side by side.
- Similar past years: the three earlier years in the country's own record closest to the latest one, and what
  followed.
- Growth in the quarter in progress: an estimate from industrial production, shown only where the method beat
  "same as last quarter" and "the long-run average" over past quarters. Its record is shown either way; where
  it did not beat them, the page says so and gives no number.
- Trade: the share of exports and imports taken by the largest partner and the largest three.

![Pressure points for Türkiye](docs/screenshots/world-pressure.png)

![Growth estimate for the United States](docs/screenshots/world-nowcast.png)

![IMF and OECD projections](docs/screenshots/world-projections.png)

"What changed" lists policy rate moves, large commodity price moves, monthly moves far outside a series' own
history, and publisher revisions. All are calculated from stored values with no commentary added.

![What changed and commodity prices](docs/screenshots/world-changes.png)

"Ask about these countries" sends a question to a language model together with the figures on file for the
selected countries, and lists those figures under the answer. It needs the AI settings below and has not
been run against a live model yet.

**What-if scenarios (`/scenarios`).** Simple arithmetic on observed figures, labeled "Hypothetical", with every
assumption listed beside the result. None is a forecast.

- If fuel prices change: the first-round effect on each economy's fuel trade balance, as a share of GDP.
- If a market buys less: which economies depend most on selling goods to it, and what a fall would be worth.
  A second table follows the loss one step further, as the economies that lost sales import less from everyone
  else. That step rests on a cruder assumption and says so.
- If an input gets dearer: which U.S. industries see costs rise most, directly and through their suppliers.

![Fuel price scenario](docs/screenshots/scenario-fuel.png)

![Input cost scenario](docs/screenshots/scenario-input.png)

**Data and coverage (`/data`).** What each indicator means and where it comes from, when each dataset was last
refreshed and when the next refresh is due, how much is on file for each country, and the addresses that
return the same figures as JSON for your own tools.

![Datasets and freshness](docs/screenshots/data-freshness.png)

**Other countries in the industry console.** Each profile shows the matching international industry in other
countries. International statistics are coarser than the profiles, so the panel names the wider industry the
figures are for.

![Pharmaceuticals abroad](docs/screenshots/international.png)

**Economic regimes (`/regimes`, `/regimes/history`).** Transparent rules classify the United States month by
month since 1920, and 63 other economies where monthly data allow. The dimensions are the direction of growth
and inflation (with a neutral band so small moves do not flip the call), monetary policy, credit, volatility, the
secular Hawk–Serpent regime (derived from ten-year real returns and inflation, not hardcoded by date), and
overlays such as recession, persistent high inflation or bubble collapse. Each call lists its inputs with their
dates, the thresholds and a one-line reason. A statistical cross-check (a hidden Markov model refitted only on
data available at the time) and band-sensitivity figures show how firm the calls are. The history page places
the calls beside Artemis Capital Management's published secular periods and 25 dated events, with U.S. asset
and industry returns for each period. The taxonomy covers 33 regimes (`/research`).

![U.S. regime calls with their inputs](docs/screenshots/regimes.png)

![Regime history since 1920 beside published periods](docs/screenshots/regimes-history.png)

**Industries across regimes (`/industries/regimes`).** Each of the 93 industries is mapped to U.S. stock-market
industry portfolios (Fama-French 49, since 1926), with an exact, partial, proxy or unavailable fit, and shared
portfolios are flagged. For every industry and regime, the matrix shows the return against the market with a
Newey–West interval. Cells are tested together with false-discovery control, and thin evidence is shown gray,
not as zero. Each industry also gets factor sensitivities with out-of-sample checks, structural hypotheses
(kept apart from the estimates), and a resilience ranking with adjustable weights. The matrix downloads as CSV.
The same evidence appears as a panel in each industry profile, and each country page shows its current regime.

![Industry by regime matrix](docs/screenshots/industries-regimes.png)

**Dragon-inspired portfolio lab (`/dragon`).** A research tool for the multi-regime portfolio idea published by
Artemis Capital Management (Cole, 2020). MarketAnalytics360 is not affiliated with Artemis, and nothing here
replicates its strategies. The published reference weights are kept apart from our reconstruction, which
labels every sleeve observed, derived or synthetic (long volatility is a synthetic put-roll model). It runs
against 100% equities, 60/40, the Permanent Portfolio, equal weight, risk parity, minimum variance, maximum
diversification and an experimental regime-tilt strategy, all over the same months and with the same costs and
disclosed leverage. You can test your own weights and run a resilience simulator of up to 100 years (block,
regime and fat-tailed bootstraps). Every result is a labeled simulation. See
[`docs/DRAGON_RESEARCH.md`](docs/DRAGON_RESEARCH.md) and the other methodology documents in `docs/`.

![Portfolio lab: published reference allocation, sleeves and benchmarks](docs/screenshots/dragon.png)

![Benchmarks over the same months and costs](docs/screenshots/dragon-benchmarks.png)

![Wealth, drawdowns, correlations and returns by regime](docs/screenshots/dragon-charts.png)

**OS page (`/os`).** A layout prototype for the wider product. Sections marked "Illustrative sample" use
made-up values and say so.

![OS page prototype](docs/screenshots/os.png)

Its "Global macro" section is real data from the same backend:

![Real macro figures on the OS page](docs/screenshots/os-macro.png)

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no further setup the app runs in demo mode: profiles and the OS prototype
work, the observed-data panel says the data backend is not connected, and the AI buttons are disabled.

## AI reports (optional)

AI calls go through a server route (`/api/ai`), so the OpenRouter key never reaches the browser.

1. Copy `.env.example` to `.env.local`.
2. Set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` (a model ID from your OpenRouter dashboard).
3. Restart the server.

The route is rate limited and requires a signed-in user once sign-in is configured.

When the data backend is connected, the server adds a numbered list of official facts to every request: the
industry's employment, establishments and wages, its largest inputs and buyers, world and U.S. growth and
inflation (with IMF projections marked as forecasts), policy rates and key commodity prices. The model is told
to quote only those figures and cite each by its id. The list is shown under the answer, and an answer that
cites an id it was not given is flagged. AI output is still labeled as unverified: the citations show where a
figure should have come from, they do not prove the model copied it correctly. This path has been tested with
the real data but not yet against a live model (no key in the development environment).

## Observed data (optional)

Needs Postgres and one ingestion run.

```bash
docker compose up -d                                   # local Postgres 16
export DATABASE_URL=postgresql://m360:m360@localhost:5432/m360
cd pipeline
uv run m360 setup                                      # schema, source registry, NAICS, crosswalks, industry mapping
uv run m360 ingest qcew --start 2022Q1                 # BLS QCEW, no key needed
uv run m360 ingest global                              # countries, World Bank, IMF, BIS, OECD, commodity prices; no key
uv run m360 ingest industry-intl                       # ILOSTAT and Eurostat industry data; no key
uv run m360 ingest trade                               # goods trade for every reporter; no key, about an hour
uv run m360 ingest io                                  # BEA input-output use table; no key
uv run m360 ingest history                             # long U.S. history for the regime and portfolio research; no key
uv run m360 status                                     # freshness and row counts
```

Then start the web app with the same `DATABASE_URL` (add it to `.env.local`).

| Job | Data | Key | Status |
|---|---|---|---|
| `m360 ingest qcew` | BLS employment, establishments and wages by NAICS | none | Run live; shown in the console |
| `m360 ingest global` | Countries; World Bank indicators and commodity prices; IMF World Economic Outlook; BIS policy rates and exchange rates; the monthly, quarterly and outlook series from BIS and the OECD, including bond yields, share prices, debt, cross-border bank claims, OECD projections and the ECB stress index (`m360 ingest current` runs those alone) | none | Run live; shown in the world view |
| `m360 ingest industry-intl` | ILOSTAT employment by industry; Eurostat value added and employment by industry | none | Run live; shown in the world view and the console |
| `m360 ingest trade` | World Bank WITS goods trade by partner and product group | none | Run live; shown in the world view, the connections page and the scenarios |
| `m360 ingest bank-links` | BIS cross-border bank lending between pairs of countries | none | Run live; shown on the connections page |
| `m360 ingest io` | BEA input-output use table, 2017 benchmark | none | Run live; shown in the console |
| `m360 ingest history` | Long U.S. history: FRED (CPI, output, rates, spreads, recessions from 1854), Fama-French 49 industry portfolios and factors (1926–), AQR time-series momentum (1985–; used in calculations only), Cboe VIX (1990–), World Bank commodity prices back to 1960 | none | Run live; shown on the regime, industry-regime and portfolio pages |
| `m360 ingest cbp` | Census County Business Patterns | `CENSUS_API_KEY` | Tested with fixtures only; shown in the console once loaded |
| `m360 ingest bea` | BEA value added by industry | `BEA_API_KEY` | Tested with fixtures only; shown in the console once loaded |
| `m360 ingest bls` | CPI, payrolls, unemployment, earnings | `BLS_API_KEY` (keyless quota is small) | Tested with fixtures only; stored, not yet shown |
| `m360 ingest fred` | FRED macro series with revision history | `FRED_API_KEY` | Tested with fixtures only; stored, not yet shown |

All keys are free. Set them as environment variables; never commit them.

**Scheduled refresh.** `.github/workflows/refresh-data.yml` runs the keyless global jobs daily and the U.S.
industry jobs weekly. It does nothing until the repository has an `INGEST_DATABASE_URL` secret; keyed jobs run
only when their key is also a secret. It can be started by hand with a list of jobs.

**Not built yet.**

- Email or push alerts, and watchlists or saved views tied to an account. The watchlist and saved views live
  in the browser and are checked when the page opens.
- Nowcasts. None is shown because none has been tested against simple baselines.
- Cross-border lending and investment, services trade, and trade in value added (multi-country input-output).
- Industry data below the broad sector outside Europe (UNIDO), and firm-level data anywhere.
- Scenarios that follow a shock past the first round (prices, demand, exchange rates).
- A public API with keys and rate limits. The JSON addresses listed on `/data` are open and read-only.

How the data is kept honest:

- `db/migrations/` holds the schema. Every observation keeps the vintage it was first seen in, so revisions
  never overwrite history.
- `data/registry/sources.json` is the source registry: license, redistribution position, cadence, attribution.
- `data/taxonomy/industry_naics.json` maps the 93 profiles to NAICS 2022 codes, each marked exact, partial or
  proxy. Four profiles have no NAICS equivalent and say so.
- `data/taxonomy/` also holds NAICS 2022, NAICS 2017 and the official concordance between them. Each link is
  marked `equivalent` (same set of businesses, safe to compare) or `partial` (overlapping, not the same series).
- `data/taxonomy/isic_rev4.csv` and `naics_2022_to_isic_4.csv` are the international classification and the
  Census link to it from NAICS 2022.
- `data/registry/global_indicators.json` lists the country indicators and says whether each is observed,
  estimated by the publisher, a forecast, or calculated here from two others.
- `data/geo/world_110m.json` holds the map outlines (Natural Earth, public domain); the script beside it
  rebuilds them.
- `data/taxonomy/bea_industries.csv` and `bea_naics_2017.csv` are BEA's industry codes and their NAICS codes.
  Each BEA industry is marked `equivalent`, `broader`, `narrower` or `overlap` against each NAICS code.

## Sign-in (optional)

Without Supabase settings the app runs in demo mode: a display name kept in the browser, no real accounts.
Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to switch to real accounts
(Supabase Auth, email and password). AI then requires a signed-in user. In a production build without
sign-in, AI is disabled unless `ALLOW_UNAUTHENTICATED_AI=true`. See `docs/SUPABASE.md` for the full setup.

## What the data is

- Industry profiles under `/data` are hand-written qualitative summaries without source citations.
- Observed series come straight from the publishers' records; nothing is estimated or filled in.
- Year-over-year changes are calculated from observed values and labeled "Derived".
- IMF and OECD projections are labeled "Forecast"; the World Bank's modelled unemployment and population
  figures and the BIS debt service ratios are labeled "Estimated".
- Medians, breadth shares, the central-bank tracker, pressure checks and similar past years are calculated here
  from published figures and labeled "Derived". The pressure checks are rules of thumb, not a rating.
- The growth estimate for the quarter in progress is this application's own, labeled "Estimated", and appears
  only where the method beat two simple guesses on past quarters.
- Scenario results are labeled "Hypothetical" and list their assumptions; they are arithmetic, not forecasts.
- Trade figures are goods only, as declared by the reporting country.
- The `/os` page is mostly illustrative sample data, labeled as such; its "Global macro" section is real.

## Checks

```bash
npm run lint
npm run typecheck
npm test            # unit tests (Vitest)
npm run build && npm run test:e2e   # browser smoke tests (Playwright)
cd pipeline && uv run pytest        # pipeline tests; needs Postgres (TEST_DATABASE_URL)
```

CI runs all of these on every push (`.github/workflows/ci.yml`).

## Stack

- Next.js 16, React 19, TypeScript, Tailwind CSS, Recharts
- Postgres (works with Supabase) for observed data; Supabase Auth for sign-in
- Python pipeline (`pipeline/`, run with `uv`) for ingestion
- OpenRouter for AI, called from the server

See `docs/ROADMAP.md` for the implementation plan and what is still open.
