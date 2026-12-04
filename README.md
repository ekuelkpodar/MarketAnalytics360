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

Without these the app still runs; the AI buttons are disabled. The route has a basic per-IP rate limit
but no authentication yet, so do not expose a deployment with a key to the public internet.

## What the data is
- Industry profiles under `/data` are hand-written qualitative summaries without source citations.
  7 of the 93 industries have macro, indicator, demographic and risk detail; the rest show empty states.
- The `/os` page is a layout prototype. Sections marked "Illustrative sample" use made-up values.
- AI output is generated from the profile only and is labeled as unverified.

## Checks
```bash
npm run lint
npm run typecheck
npm test            # unit tests (Vitest)
npm run build && npm run test:e2e   # browser smoke tests (Playwright)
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
