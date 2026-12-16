import { DatasetInfo } from "./observedTypes";
import { Indicator } from "./world";

export interface CatalogIndicator {
  indicator: Indicator;
  frequency: string | null;
  /** Economies (not groups) with at least one value. */
  countries: number;
  latest: string | null;
}
export interface CatalogDataset extends DatasetInfo {
  /** The date by which a refresh is due: the last successful refresh plus the dataset's allowed age. */
  dueBy: string | null;
  series: number;
}
export interface CountryCoverage {
  iso3: string;
  name: string;
  region: string | null;
  indicators: number;
  trade: boolean;
  industries: boolean;
}
export interface DataCatalog {
  status: "ok" | "no_data" | "not_connected" | "error";
  indicators: CatalogIndicator[];
  datasets: CatalogDataset[];
  coverage: CountryCoverage[];
}

export const API_ROUTES: { path: string; returns: string }[] = [
  { path: "/api/regimes?horizon=6&band=0.25&lag=0", returns: "U.S. regime calls since 1920 (growth-inflation, monetary, credit, volatility, secular) with inputs, thresholds and rationale; transition table, band sensitivity, statistical cross-check, eras, events and returns by period." },
  { path: "/api/regimes/countries?country=<ISO3>", returns: "Current growth-inflation, monetary, credit and stress regime for each economy with enough monthly data; one economy with its history when country is given." },
  { path: "/api/regimes/definitions", returns: "The regime taxonomy with definitions, indicators, entry and exit rules and references, plus historical eras and dated events." },
  { path: "/api/industries/regime-matrix?format=csv&metric=relativeMean", returns: "Every industry against every detectable regime: mean, interval, months, episodes, false-discovery result and class. JSON, or CSV with format=csv." },
  { path: "/api/industries/<id>/regimes", returns: "One industry's regime evidence: mapping, regime results, factor sensitivities, resilience scores and structural hypotheses." },
  { path: "/api/dragon?trend=synthetic", returns: "Published Dragon reference weights, sleeve methods and benchmark backtests over the same months and costs." },
  { path: "POST /api/portfolio/backtest", returns: "Backtest a hypothetical allocation (weights summing to 100) beside chosen benchmarks. Validated; rate-limited." },
  { path: "POST /api/portfolio/simulate", returns: "Long-horizon resilience simulation (up to 100 years, 2,000 paths), reproducible by seed. Validated; rate-limited." },
  { path: "/api/research/evidence", returns: "The sources, datasets and citations behind the regime and portfolio research." },
  { path: "/api/world?indicator=<id>&asOf=<date>&format=csv", returns: "One indicator for every economy: latest value, previous value and recent history. JSON, or CSV with format=csv." },
  { path: "/api/world/countries/<ISO3>?asOf=<date>", returns: "Everything on file for one economy: all indicators, current conditions, pressure checks, peer scorecard, forecasts compared, similar past years, trade and industry structure." },
  { path: "/api/world/compare?indicator=<id>&countries=USA,DEU", returns: "One indicator over time for up to five economies." },
  { path: "/api/world/summary", returns: "The global dashboard as data: headline numbers, breadth measures, regional medians and each economy against its own past." },
  { path: "/api/links?country=<ISO3>", returns: "Goods trade links. Without a country: the largest flows and every reporter's partner concentration. With one: its partners, the economies that rely on it, and bank lending to and from it." },
  { path: "/api/risk?format=csv", returns: "The pressure checks for every economy with enough figures on file. JSON, or CSV with format=csv." },
  { path: "/api/world/pulse", returns: "Recent policy-rate moves, commodity prices, unusual moves and revisions." },
  { path: "/api/scenarios?kind=fuel|market|input&pct=<n>", returns: "What-if arithmetic, labeled hypothetical, with the figures it is based on. The market scenario includes a second round." },
  { path: "/api/catalog", returns: "This page as data: indicator dictionary, dataset freshness and coverage by country." },
  { path: "/api/industries/<id>/observed", returns: "U.S. official statistics matched to an industry profile." },
  { path: "/api/industries/<id>/linkages", returns: "U.S. suppliers and customers of an industry from the input-output table." },
  { path: "/api/industries/<id>/international", returns: "The matching international industry in other countries: employment and value added." }
];
