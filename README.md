# MarketAnalytics360

An industry intelligence dashboard: 93 industry profiles, official U.S. statistics matched to each profile
through NAICS, and AI reports written from the profile. Every figure on screen is labeled with what it is —
observed, derived, estimated, sample or AI-generated — and where data is missing the app says so instead of
filling the gap.

![Landing page](docs/screenshots/landing.png)

## What you get

**Industry console.** Pick an industry to see its profile, value chain, indicators and risks. Seven of the 93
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

**OS page (`/os`).** A layout prototype for the wider product. Sections marked "Illustrative sample" use
made-up values and say so.

![OS page prototype](docs/screenshots/os.png)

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

The route is rate limited and requires a signed-in user once sign-in is configured. AI output is generated
from the profile only and is labeled as unverified.

## Observed data (optional)

Needs Postgres and one ingestion run.

```bash
docker compose up -d                                   # local Postgres 16
export DATABASE_URL=postgresql://m360:m360@localhost:5432/m360
cd pipeline
uv run m360 setup                                      # schema, source registry, NAICS, crosswalks, industry mapping
uv run m360 ingest qcew --start 2022Q1                 # BLS QCEW, no key needed
uv run m360 status                                     # freshness and row counts
```

Then start the web app with the same `DATABASE_URL` (add it to `.env.local`).

| Job | Data | Key | Status |
|---|---|---|---|
| `m360 ingest qcew` | BLS employment, establishments and wages by NAICS | none | Run live; shown in the console |
| `m360 ingest cbp` | Census County Business Patterns | `CENSUS_API_KEY` | Tested with fixtures only; shown in the console once loaded |
| `m360 ingest bea` | BEA value added by industry | `BEA_API_KEY` | Tested with fixtures only; shown in the console once loaded |
| `m360 ingest bls` | CPI, payrolls, unemployment, earnings | `BLS_API_KEY` (keyless quota is small) | Tested with fixtures only; stored, not yet shown |
| `m360 ingest fred` | FRED macro series with revision history | `FRED_API_KEY` | Tested with fixtures only; stored, not yet shown |

All keys are free. Set them as environment variables; never commit them.

How the data is kept honest:

- `db/migrations/` holds the schema. Every observation keeps the vintage it was first seen in, so revisions
  never overwrite history.
- `data/registry/sources.json` is the source registry: license, redistribution position, cadence, attribution.
- `data/taxonomy/industry_naics.json` maps the 93 profiles to NAICS 2022 codes, each marked exact, partial or
  proxy. Four profiles have no NAICS equivalent and say so.
- `data/taxonomy/` also holds NAICS 2022, NAICS 2017 and the official concordance between them. Each link is
  marked `equivalent` (same set of businesses, safe to compare) or `partial` (overlapping, not the same series).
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
- The `/os` page is mostly illustrative sample data, labeled as such.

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
