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
