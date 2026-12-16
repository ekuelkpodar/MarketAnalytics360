# MarketAnalytics360 implementation roadmap

> Regime and Dragon portfolio research status: see [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md).

Derived from the *Implementation Blueprint* (December 2026) and checked against the code in this repository. The blueprint's own schedule (section 11) is kept as the backbone; this document adds a stabilization phase in front of it, breaks each period into concrete work, and attaches exit criteria taken from the blueprint's "definition of done".

Items marked **(recommendation)** are judgment calls that go beyond or narrow what the blueprint says.

## 1. What the blueprint asks for

The blueprint turns the current dashboard into an "intelligence operating system" with five layers:

| Layer | What it means in practice |
|---|---|
| Observation | Ingest economic data, filings, regulations, research and news from authoritative sources |
| Knowledge | A temporal knowledge graph of industries, companies, regulations and so on, with provenance on every fact |
| Analytical | Statistics, econometrics, forecasting, input-output modeling and network science |
| Cognitive | AI research workflows that cite sources and are verified, never the source of truth |
| Decision | Workspaces, scenarios, alerts, reports and an opportunity engine |

Three rules run through the whole document and should be treated as non-negotiable:

1. **Unknown stays unknown.** No generic or fabricated numbers standing in for missing data.
2. **Every quantitative claim is traceable** to a source record or a calculation, with observed date, release date and revision history.
3. **Every value shown carries its information state**: observed, derived, estimated, forecast or hypothetical.

The long-term targets (1,000+ industries, 10 million companies, 100+ sources, 50 agent roles, 40 modules) are explicitly ambitions, not commitments. The blueprint also says the schedule is illustrative and depends on staffing and funding.

## 2. Where the code is today

The blueprint's baseline was confirmed against the repository:

| Blueprint claim | Finding | Where |
|---|---|---|
| 93 industry profiles, 19 categories | Confirmed | `data/industries.json` |
| Seven detailed supporting profiles | Confirmed: 7 each for demographics, indicators, macro and risks | `data/*.json` |
| Two value-chain and player profiles | Confirmed | `data/players.json`, `data/valueChains.json` |
| Generic fallback data | Confirmed: the other 86 industries get identical invented segments, shares and risk scores | `lib/dataLoader.ts:43-125` |
| Demo authentication | Confirmed: any email and password is accepted and stored in localStorage | `components/AuthModal.tsx:35-38` |
| Browser-stored API keys | Confirmed: the OpenRouter key lives in localStorage and is sent from the browser | `components/AiReportPanel.tsx`, `lib/openrouterClient.ts` |
| Stub exports | Confirmed: an `alert()` and buttons with no handlers | `app/os/page.tsx:137`, `:758-760` |
| Incomplete agent context | Confirmed: all agents receive one shared prompt and no tools or retrieval | `lib/openrouterAgents.ts` |

Three further gaps the blueprint does not call out:

- The report prompt tells the model to "fabricate plausible example data when real-time data is unavailable" (`components/AiReportPanel.tsx:91`). This directly violates rule 1.
- The OS page's indicator hub, shock radar and comparison figures are synthetic series generated in code (`lib/advancedData.ts`) and are displayed without any "sample data" label.
- There are no tests, no CI, no backend and no database. `next` is pinned at 14.2.4, which is many security patch releases behind the 14.2 line.

## 3. Assessment

- **The gap is mostly data, not UI.** The blueprint says so itself: "the largest challenge is reliable data acquisition and validation." The existing UI is a reasonable shell; almost everything behind it has to be built.
- **The scope is far larger than the schedule implies for a small team.** Forty modules, fifty agent roles and ten verticals in 24 months assumes the "growth" staffing row (10 to 30 people). With one to three people, the first twelve months below are realistic only for two or three verticals.
- **Start narrower than the blueprint's ten verticals (recommendation).** Begin with healthcare/health IT, pharmaceuticals/biotech and energy/utilities. Their core data is US federal and free to use (ClinicalTrials.gov, FDA, PubMed, CMS, EIA, FERC, Federal Register), they are regulation-heavy, which is where the blueprint sees differentiation, and the pharmaceutical workspace is already specified in section 08.
- **Licensing gates several listed sources.** Crunchbase, PitchBook, NewsAPI, OpenCorporates and social platforms restrict commercial redistribution or require paid contracts. Their terms must be checked before any of them enters the plan. US federal sources, World Bank, OECD, Eurostat, GLEIF, OpenAlex and GDELT are the safe starting set.
- **Defer the heavy infrastructure.** The blueprint's own advice is PostgreSQL + pgvector, Python, object storage and one graph store. Kafka, Iceberg, Spark, ClickHouse and a separate triplestore should wait until measurements demand them. **(Recommendation)** Model the first graph as node and edge tables in PostgreSQL with validity dates, and move to Neo4j only when traversal queries outgrow it.

## 4. Roadmap at a glance

| Phase | Period | Theme | Proof it is done |
|---|---|---|---|
| 0 | Weeks 1–4 | Stabilize and stop misleading | No unlabeled invented data; real exports; CI green |
| 1 | Months 1–3 | Secure backend, source registry, taxonomy, first verified data | A real series is shown with source, release date and freshness |
| 2 | Months 4–6 | Deep dossiers, company database, initial graph | 20–30 industries with documented completeness |
| 3 | Months 7–9 | Cited AI reports, regulatory intelligence, paid pilots | Citation-correctness evaluation passes; first paying pilot |
| 4 | Months 10–12 | Forecasting, economic dependencies, opportunity engine | Forecasts beat naive baselines out of sample |
| 5 | Months 13–18 | Enterprise workspaces, scenarios, international and scientific data, graph analytics | Tenant isolation independently tested |
| 6 | Months 19–24 | Public API, integrations, broader coverage | Measured service objectives; repeat-use customers |

Phase 0 overlaps the start of Phase 1.

## 5. Phase detail

### Phase 0: stabilize the existing app (weeks 1–4)

**Status: implemented.** Differences from the plan below: the AI "basket trend, company movers and top stories" snapshot was removed outright because it could only ever be invented; the mock charts on the indicator panels were removed; PDF and HTML export buttons were removed rather than wired (PDF moves to Phase 3); the sign-in modal became a labeled demo session with no password. The Next.js major upgrade that was left open here was done in Phase 1.

This is the blueprint's closing instruction: fix fallback data, authentication, secret handling, agent context, dependency security, export stubs, tests and CI before anything else.

| Work item | Detail |
|---|---|
| Remove fabricated fallbacks | Replace the four `build*Fallback` functions with an explicit "no data yet" state. Panels render an empty state instead of invented shares. |
| Remove the fabrication instruction | Rewrite the prompt at `AiReportPanel.tsx:91`. Reports must say what is unknown. |
| Label sample data | Everything from `lib/advancedData.ts` gets a visible "illustrative sample" badge. This is the first use of the information-state labels. |
| Move the API key server-side | Add a Next.js route handler that proxies OpenRouter using a server environment variable. Remove key entry from the browser for hosted use. |
| Honest auth | Either remove the sign-in modal or mark it as demo-only until Phase 1 replaces it. |
| Real exports | Implement JSON snapshot and Markdown export; wire or remove the PDF and HTML buttons. |
| Agent context | Pass the selected industry bundle and per-agent focus into `runMultiAgent`; return structured output. |
| Engineering hygiene | Upgrade `next` to the latest 14.2 patch, run `npm audit`, add ESLint, type-check, unit tests for the loaders, a Playwright smoke test and a GitHub Actions workflow. |
| Runtime validation | `zod` is already a dependency; validate every JSON dataset at load. |

Exit criteria: no number appears on screen without being either sourced or labeled as sample; CI runs lint, type-check, tests and build on every push.

### Phase 1: foundation (months 1–3)

Blueprint deliverables: secure backend, source catalog, taxonomy, first verified datasets.

**Status: data foundation and Supabase sign-in in place; three datasets and the first real Supabase deployment remain.** Hosting decision: Supabase.

| Item | State |
|---|---|
| PostgreSQL schema with vintages, raw-record store, audit log | Done (`db/migrations/0001_foundation.sql`) |
| Source registry with license and redistribution fields | Done (`data/registry/sources.json`) |
| NAICS 2022 spine and mapping of all 93 profiles | Done; 89 mapped (exact, partial or proxy), 4 have no NAICS equivalent. ISIC Rev. 4 and the Census NAICS 2022 to ISIC concordance are loaded (`0005_global.sql`). SIC and SOC crosswalks not started |
| NAICS 2017 to 2022 concordance | Done: the official 2017 code list and 6-digit concordance are loaded and extended to every level, each link marked equivalent or partial (`db/migrations/0003_naics_concordance.sql`). 117 of the 129 mapped codes have an equivalent 2017 code; the other 12 (retail and publishing/media codes reorganised in 2022) do not |
| Ingestion pipeline (Python CLI, scheduled-job ready) | Done. A scheduled GitHub Actions workflow (`refresh-data.yml`) runs the jobs once the repository has a database secret; it has not run yet |
| BLS QCEW (employment, establishments, wages by NAICS) | Done and loaded live, 2022 Q1 onward |
| BLS headline series (CPI, payrolls, unemployment, earnings) | Job written and tested with fixtures; the keyless API quota blocked a live run, so it needs `BLS_API_KEY` |
| FRED/ALFRED with source vintages | Job written and tested with fixtures; never run live (needs `FRED_API_KEY`) |
| Census County Business Patterns (establishments, employment, payroll by NAICS) | Job written and tested with fixtures; never run live (needs `CENSUS_API_KEY`). Shown in the industry console below the BLS series, matched through the concordance; categories that changed in 2022 show an explanation instead of values. Checked in the browser with a synthetic test extract only |
| BEA GDP by industry (annual value added) | Job written and tested with fixtures; never run live (needs `BEA_API_KEY`). Shown in the industry console as a value added section: the matching BEA industry where one exists, otherwise the narrowest BEA industry that contains the category, labeled as broader. Checked in the browser with a synthetic test extract only |
| BEA industry crosswalk | Done: BEA's own table of its 582 industry codes and their 2017 NAICS codes is loaded, and links to every NAICS level in 2017 and 2022 are derived and marked equivalent, broader, narrower or overlap (`db/migrations/0004_bea_crosswalk.sql`). At the level the GDP-by-industry job reads, 28 of the 129 mapped codes have an equivalent BEA industry, 99 sit inside a broader one and 2 have neither |
| UI: real series with source, freshness and stale warning | Done for the industry console and the world view. The OS page has a real macro section; its other sections are still sample data |
| Countries and country-level data (brought forward from Phase 5) | Done and loaded live, no keys: World Bank country list and 40 indicators, IMF World Economic Outlook (projections stored as forecasts), BIS policy rates, exchange rates, consumer prices, real exchange rates, house prices and credit, OECD quarterly GDP, unemployment, industrial production and leading indicators, World Bank commodity prices. Series can belong to a country (`0005_global.sql`) and to an ISIC industry (`0007_industry_trade.sql`) |
| World view (`/world`) | Done: map, tiles and table of economies for one indicator; country panel with current conditions, a peer scorecard, goods trade, industry structure and a derived growth-cycle position; scatter of two indicators; comparison with indexing; country groups; "as known on" a date; a what-changed feed with unusual moves; CSV export and print; views and a watchlist saved in the browser; a question box grounded in the figures on file (not yet run against a live model) |
| Trade and industries by country (brought forward from Phase 5) | Done and loaded live, no keys: goods trade by partner and product group for 169 reporters (World Bank WITS), employment by ISIC section (ILOSTAT), value added and employment by industry for Europe (Eurostat). Shown in the world view and, for each profile, in the industry console. Services trade, trade in value added, and industry detail outside Europe are not built |
| Global dashboard (`/overview`) | Done: headline numbers, six breadth measures, regional medians, every economy against its own ten-year average, and a central-bank tracker from month-end rates. A calendar of upcoming releases and exact meeting dates are not built: the publishers' calendars are not loaded |
| Markets, debt and cross-border finance | Done and loaded live, no keys: ten-year yields, three-month rates and share prices (OECD); debt service, credit by sector and foreign banks' cross-border claims (BIS); reserves, external debt, remittances, services trade and tourism (World Bank). Credit spreads, volatility, portfolio flows and bilateral bank lending are not built |
| Country analysis | Done: rule-of-thumb pressure checks, IMF and OECD projections side by side, similar past years, partner concentration in trade, and a quarterly growth estimate from industrial production that is shown only where it beat two simple baselines on past quarters. World Bank projections and estimates for other indicators are not built |
| Connections (`/links`), pressure points (`/risk`) and written brief (`/brief`) | Done: goods flows on a map, who relies on whom, partner concentration, and bank lending between pairs of countries (BIS, loaded live, `0008_bank_claims.sql`); the pressure checks for every economy side by side with a year-earlier count; a brief assembled by fixed rules with no language model. The market scenario follows a loss into a second round. A market stress index (ECB) is loaded. Portfolio and direct investment by partner, remittance corridors and credit spreads are not built |
| Still open from the global plan | A forecast track record (only one edition of each outlook is on file so far), an events timeline and release calendar (no source chosen), trade in value added (the OECD endpoint returned an error when tried), sub-national regions, industry data from UNIDO, company data and news (need a decision on sources and licences), accounts, email alerts and a keyed public API (need a hosted database and an email service), an events and sanctions tracker |
| Scenarios (`/scenarios`, a first step toward Phase 5) | Done: first-round arithmetic for fuel prices, a market buying less, and input costs through the U.S. input-output table, each labeled hypothetical with its assumptions. Nothing follows a shock past the first round |
| Data dictionary and coverage (`/data`) | Done: indicator dictionary, dataset freshness with refresh due dates, coverage by country, and the read-only JSON addresses |
| Input-output linkages (brought forward from Phase 4) | Done and loaded live, no key: BEA's 2017 detailed use table (`0006_input_output.sql`). The console shows the largest inputs and buyers per NAICS category. Derived exposure measures (for example to a commodity price) are not built |
| AI grounded in official data (first step of Phase 3) | Done in code: the server adds numbered official facts to each AI request, the model must cite them, the list is shown with the answer and unknown citations are flagged. Not yet run against a live model; no citation-correctness evaluation yet |
| Managed auth, roles | Done in code for Supabase (`docs/SUPABASE.md`): email and password sign-in, session refresh, AI restricted to signed-in users, audit entries, roles table, row level security on every table. Verified against a stand-in auth server, not yet against a real Supabase project. No feature is restricted by role yet |
| pgvector, object storage, FastAPI service | Not started. The web app reads Postgres directly for now; raw payloads are kept in Postgres |
| Next.js major upgrade | Done: Next.js 16 and React 19; `npm audit` reports no known vulnerabilities |

| Workstream | Deliverables |
|---|---|
| Backend | PostgreSQL with pgvector; a Python service (FastAPI) for ingestion and analytics; object storage for raw files. Managed auth (the blueprint lists Supabase Auth, Keycloak and Auth0) with roles and an audit log. |
| Source registry | A table for every source: access terms, cost, refresh cadence, coverage, schema, attribution and redistribution rights. No source is ingested without a registry entry. |
| Observation model | One schema for all time series: value, unit, geography, method, observed date, release date, revision and ingestion timestamp. Keep vintages from day one so later backtests are free of look-ahead. |
| Medallion pipeline | Bronze (immutable raw), silver (normalized), gold (metrics). Start with scheduled Python jobs (Dagster or plain cron); no streaming yet. |
| Taxonomy | Load NAICS as the spine, with versioned crosswalks to ISIC, SIC and SOC. Map the existing 93 profiles to NAICS codes. Keep industry, technology and product categories as separate linked types. |
| First datasets | FRED/ALFRED (macro with vintages), BLS QCEW and CES (employment and wages by NAICS), BEA (GDP by industry, input-output tables), Census (establishment counts). |
| UI | Replace the synthetic indicator hub with real series. Add source, release date and stale-data warnings to every chart. |

Exit criteria: provenance and freshness rows of the definition of done are met for the loaded datasets; the macro panel for any NAICS-mapped industry shows real employment, wage and output series.

Decisions needed at the start of this phase are listed in section 8.

### Phase 2: dossiers, companies and the first graph (months 4–6)

Blueprint deliverables: 20–30 deeply researched industries, company database, initial graph.

| Workstream | Deliverables |
|---|---|
| Dossier schema | The 13 research dimensions from section 03 as a versioned, evidence-backed record. Each field stores value, citation, publication date, confidence and method, or is explicitly empty. |
| Dossier content | 20–30 industries inside the starting verticals. A completeness score per dossier is published in the UI (the "coverage" criterion). |
| Company database | SEC EDGAR filers and XBRL financials keyed by CIK; GLEIF legal entities and parent links keyed by LEI. Entity resolution between them, with matching accuracy measured on a hand-labeled sample. |
| Vertical data | Healthcare and pharma: ClinicalTrials.gov, FDA approvals, CMS, PubMed. Energy: EIA, FERC. Procurement: USAspending. |
| Initial graph | Entities, relationships and assertions with effective dates, confidence and source. First ontology domains: industry, organizations, regulation, geography, evidence, time. |
| UI | Industry explorer rebuilt on dossiers; company explorer; a first graph view (Cytoscape or Sigma). |

Exit criteria: documented completeness per industry; entity-resolution accuracy reported; every graph edge has a source.

### Phase 3: cited research, regulatory intelligence and pilots (months 7–9)

Blueprint deliverables: cited AI reports, regulatory intelligence, paid pilots.

| Workstream | Deliverables |
|---|---|
| Research workflows | Replace the single-prompt agents with the blueprint's lifecycle: plan and budget, retrieval and graph queries and calculations, verification, synthesis, optional human review. Durable workflow state and per-run cost limits. |
| Typed tools | Agents get tools that query the warehouse, graph and document index. They do not produce statistics from memory. Treat retrieved documents as untrusted input (prompt-injection defense). |
| First agent roles | About eight of the fifty: orchestrator, industry analyst, company analyst, regulatory analyst, data-quality agent, citation reviewer, statistics reviewer, editor. Roles are on-demand workflows, not running processes. |
| Evaluation | A fixed test set scoring citation correctness and groundedness; runs in CI. Reports separate observations from inferences. |
| Regulatory monitor | Federal Register, Regulations.gov, eCFR and Congress.gov ingested and linked to affected industries and companies in the graph; alerts on changes. |
| Report builder | Reproducible reports: each stores the data snapshot and model version it was built from. PDF export. |
| Commercial | Stripe billing; Explorer, Pro and Research tiers; two or three paid pilots in the starting verticals. |

Exit criteria: citation-correctness and groundedness thresholds met; reports reproducible from stored data; at least one paying pilot.

### Phase 4: prediction, dependencies and opportunities (months 10–12)

Blueprint deliverables: predictive analytics, economic dependencies, opportunity engine.

| Workstream | Deliverables |
|---|---|
| Forecasting | Employment, output and demand forecasts using StatsForecast and statsmodels, with rolling, vintage-aware backtests, naive and seasonal baselines, and prediction intervals. Model versions tracked in MLflow. |
| Input-output model | Leontief model on BEA tables: `x = (I − A)⁻¹ d`. A shock simulator shows upstream and downstream effects, labeled as hypothetical and with the fixed-coefficient limitation stated. |
| Network metrics | Centrality and betweenness over the industry dependency network to flag critical intermediaries. |
| Opportunity engine | Ranked, explainable signals such as demand growing faster than competition, new regulation creating software needs, and procurement matching a capability profile. Each signal links to its evidence. |
| Risk command | Replace the synthetic shock radar with scores derived from real exposures. |

Exit criteria: forecasts beat baselines out of sample; interval coverage is measured and reported; no hypothetical output is presented as an empirical forecast.

### Phase 5: enterprise, scenarios, international and science (months 13–18)

Combines the blueprint's months 13–15 and 16–18.

- **Enterprise workspaces:** multi-tenancy with verified isolation, RBAC and entitlements, licensing enforcement per dataset, audit logs, backup and recovery, single sign-on. Independent security test.
- **Scenario simulator:** Monte Carlo and scenario matrices on top of the forecasting and input-output models.
- **More industries:** extend to the remaining recommended verticals (financial services, insurance, defense, telecommunications, manufacturing).
- **International data:** World Bank, IMF, OECD (including inter-country input-output), Eurostat, UN Comtrade; ISIC, NACE and HS crosswalks; EUR-Lex.
- **Scientific intelligence:** OpenAlex, PatentsView, arXiv and Crossref linked to companies, technologies and institutions; technology radar.
- **Graph analytics:** community detection, link prediction, cascade and contagion models; GraphRAG for research workflows. This is the point to decide on a dedicated graph database.
- **Strategic frameworks:** generate Five Forces, PESTEL, value-chain and similar views from dossier data rather than from free-form model output.

Exit criteria: tenant isolation verified by an independent test; defined service objectives in place.

### Phase 6: platform and scale (months 19–24)

- Public API with usage-based billing; integrations through MCP and webhooks.
- Ecosystem links named in section 12: AEGIS-T2A for governed agent execution, GoHighLevel for CRM, Strategic Now for publishing.
- Broader industry and country coverage; UI internationalization.
- Infrastructure added only where measurements justify it (analytics warehouse, streaming, distributed compute).
- NIST AI RMF alignment documented.

Exit criteria: measured availability against objectives; paying customers showing repeat use; explicit redistribution rights for every commercial dataset.

## 6. Sequencing the forty modules

| Wave | Phases | Modules |
|---|---|---|
| 1 | 1–2 | Macroeconomics, Industry, Market, Labor, Company, Financial, Value chains, Demographic, Geographic, Regulatory |
| 2 | 3–4 | Competition, Business models, Supply, Demand, Procurement, Legal, Political, Energy, Risk, Opportunity, Predictive, Network, Investment (public filings only) |
| 3 | 5 | Trade, Geopolitical, Scientific, Patent, Technology, Innovation, Institutional, Scenario, Supply chains, Infrastructure, Environmental |
| 4 | 6 | Microeconomics, Consumer, Sentiment, Cybersecurity, Foresight, Decision |

Wave 4 modules depend on data that is licensed, noisy or hard to verify (pricing, consumer behavior, social sentiment, threat feeds), so they come last.

## 7. Main risks

| Risk | Mitigation |
|---|---|
| Scope outruns the team | Hold to two or three verticals until pilots pay; treat the long-term targets as direction only |
| Data licensing blocks commercial use | Source registry gate from Phase 1; public-domain sources first |
| Entity resolution quality | Start with identifier-based joins (CIK, LEI); measure accuracy on labeled data before expanding |
| AI output that looks authoritative but is wrong | Tool-only statistics, verification step, evaluation suite in CI, information-state labels |
| Look-ahead leakage in forecasts | Store vintages from the first ingestion |
| Infrastructure cost and complexity | PostgreSQL-first; add components only on measured need |
| No validated demand | Pilots in Phase 3 are the checkpoint; revisit the plan if none convert |

## 8. Decisions needed before Phase 1

1. **Team and budget.** Which staffing row of the blueprint's cost table applies? This sets how many verticals are realistic.
2. **Starting verticals.** Confirm or change the three recommended above.
3. **Hosting and auth.** Managed (Supabase gives PostgreSQL, pgvector, auth and storage in one service) or self-managed on a chosen cloud.
4. **Model access.** Keep OpenRouter behind a server proxy, or contract directly with a model provider.
5. **AEGIS-T2A.** Whether it is ready to be the orchestration layer in Phase 3, or whether to start with a simpler workflow engine and integrate later.
6. **Bring-your-own-key.** Whether the hosted product still lets users supply their own model key.

## 9. First two weeks

1. Delete the fallback builders and add empty states (`lib/dataLoader.ts`, the five panels).
2. Fix the fabrication prompt and badge all sample data.
3. Add the server-side OpenRouter proxy and remove client-side key handling.
4. Implement JSON and Markdown export.
5. Upgrade `next`, add lint, type-check, tests and the CI workflow.
6. Draft the source registry and observation schemas and stand up PostgreSQL.
7. Map the 93 industries to NAICS codes.
