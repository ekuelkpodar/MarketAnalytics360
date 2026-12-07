# Market 360° – AI-Powered Industry Intelligence Dashboard

## Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Run the dev server:
   ```bash
   npm run dev
   ```
3. Open http://localhost:3000.

## AI configuration
AI calls go through a server route (`/api/ai`), so the OpenRouter key never reaches the browser.

1. Copy `.env.example` to `.env.local`.
2. Set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` (a model ID from your OpenRouter dashboard).
3. Restart the server.

Without these the app still runs; the AI buttons are disabled. The route is rate limited, and requires a
signed-in user once sign-in is configured (see below).

## What the data is
- Industry profiles under `/data` are hand-written qualitative summaries without source citations.
  7 of the 93 industries have macro, indicator, demographic and risk detail; the rest show empty states.
- The `/os` page is a layout prototype. Sections marked "Illustrative sample" use made-up values.
- AI output is generated from the profile only and is labeled as unverified.

## Observed data (optional)
The "Observed data" panel shows real U.S. employment, establishment and wage series by NAICS industry from
the Bureau of Labor Statistics. It needs Postgres and one ingestion run. Without them the panel says the
data backend is not connected and the rest of the app works as before.

```bash
docker compose up -d                                   # local Postgres 16
export DATABASE_URL=postgresql://m360:m360@localhost:5432/m360
cd pipeline
uv run m360 setup                                      # schema, source registry, NAICS, industry mapping
uv run m360 ingest qcew --start 2022Q1                 # BLS QCEW, no key needed
uv run m360 status                                     # freshness and row counts
```
Then start the web app with the same `DATABASE_URL` (add it to `.env.local`).

Other jobs: `uv run m360 ingest bls` (CPI, payrolls, unemployment, earnings; set `BLS_API_KEY` because the
keyless quota is small) and `uv run m360 ingest fred` (needs `FRED_API_KEY`), `uv run m360 ingest cbp` (Census County Business Patterns;
needs `CENSUS_API_KEY`) and `uv run m360 ingest bea` (BEA value added by industry; needs `BEA_API_KEY`).
All three keys are free. The FRED, Census and BEA jobs are tested with fixtures and have not yet been run
against the live APIs. County Business Patterns and BEA value added appear in the industry console once loaded; FRED data is stored but not yet shown.

- `db/migrations/` holds the schema. Every observation keeps the vintage it was first seen in, so revisions
  never overwrite history.
- `data/taxonomy/` holds NAICS 2022, NAICS 2017 and the official concordance between them. The pipeline marks
  each link `equivalent` (same set of businesses, safe to compare) or `partial` (overlapping, not the same series).
- `data/taxonomy/bea_industries.csv` and `bea_naics_2017.csv` are BEA's industry codes and their NAICS codes. The
  pipeline marks each BEA industry `equivalent`, `broader`, `narrower` or `overlap` against each NAICS code.
- `data/registry/sources.json` is the source registry: license, redistribution position, cadence, attribution.
- `data/taxonomy/` holds NAICS 2022 and the mapping from the 93 profiles to NAICS codes, each marked
  exact, partial or proxy. Four profiles have no NAICS equivalent.

## Sign-in (optional)
Without Supabase settings the app runs in demo mode: a display name kept in the browser, no real accounts.
Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to switch to real accounts
(Supabase Auth, email and password). AI then requires a signed-in user. In a production build without
sign-in, AI is disabled unless `ALLOW_UNAUTHENTICATED_AI=true`. See `docs/SUPABASE.md` for the full setup.

## Checks
```bash
npm run lint
npm run typecheck
npm test            # unit tests (Vitest)
npm run build && npm run test:e2e   # browser smoke tests (Playwright)
cd pipeline && uv run pytest        # pipeline tests; needs Postgres (TEST_DATABASE_URL)
```
CI runs all of these on every push (`.github/workflows/ci.yml`).

See `docs/ROADMAP.md` for the implementation plan.

## Preview
![Market 360 Dashboard](./public/market-360-dashboard.svg)

## Stack
- Next.js + React + TypeScript
- Tailwind CSS for UI
- Recharts for charts
- Local JSON data under `/data` (extend as needed).
