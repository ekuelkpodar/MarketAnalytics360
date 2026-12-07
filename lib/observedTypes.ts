// Shapes returned by /api/industries/[id]/observed. Shared by server and browser.

export type NaicsFit = "exact" | "partial" | "proxy";

export interface ObservedPoint {
  /** First day of the period, ISO date. */
  period: string;
  value: number;
  /** How many times the value has been revised since we first stored it. */
  revisions: number;
  /** Publisher's quality flag for this value, when it states one (Census noise range: G, H or J). */
  flag?: string | null;
}

export interface ObservedSeries {
  measure: "employment" | "establishments" | "avg_weekly_wage" | "employment_mid_march" | "annual_payroll" | "value_added";
  unit: string;
  frequency: "monthly" | "quarterly" | "annual";
  seasonalAdjustment: string;
  /** Date the newest value in this series was first stored. */
  latestVintage: string;
  points: ObservedPoint[];
}

/** How a NAICS 2022 category relates to the older category a publisher used. */
export interface ConcordanceLink {
  version: number;
  code: string;
  title: string;
  /** "equivalent": same set of businesses. "partial": overlapping, not the same series. */
  relation: "equivalent" | "partial";
}

/** Census County Business Patterns for one NAICS 2022 category. */
export interface AnnualBlock {
  /** The older categories this one corresponds to. Empty when the concordance is not loaded. */
  links: ConcordanceLink[];
  /** Only series whose category covers exactly the same businesses. Never a partial match. */
  series: ObservedSeries[];
}

/** The BEA industry used for a NAICS category, and how it relates to that category. */
export interface BeaIndustry {
  code: string;
  title: string;
  level: "sector" | "summary" | "underlying_summary" | "detail";
  /** "equivalent": same industries. "broader": the BEA industry contains the category and more. */
  relation: "equivalent" | "broader";
}

/** BEA value added for one NAICS 2022 category. */
export interface ValueAddedBlock {
  /** Null when no BEA industry equals or contains the category. */
  industry: BeaIndustry | null;
  /** Null when BEA values for that industry are not on file. */
  series: ObservedSeries | null;
}

export interface NaicsBlock {
  code: string;
  title: string;
  fit: NaicsFit;
  /** Ownership the series below describe, e.g. "Private". Null when there is no data. */
  ownership: string | null;
  series: ObservedSeries[];
  /** Null when County Business Patterns is not in the source registry. */
  annual: AnnualBlock | null;
  /** Null when BEA GDP by industry is not in the source registry. */
  valueAdded: ValueAddedBlock | null;
}

export interface DatasetInfo {
  id: string;
  name: string;
  publisher: string;
  attribution: string;
  sourceUrl: string;
  methodologyUrl: string | null;
  refreshCadence: string;
  redistribution: "allowed" | "restricted" | "review";
  /** When the last successful ingestion finished. Null if it has never succeeded. */
  lastSuccess: string | null;
  isStale: boolean;
  staleAfterDays: number;
}

export type ObservedStatus =
  | "ok"
  /** No DATABASE_URL on the server. */
  | "not_connected"
  /** The industry has no NAICS equivalent. */
  | "unmapped"
  /** Mapped, but the dataset holds nothing for those codes. */
  | "no_data"
  | "error";

export interface IndustryObserved {
  status: ObservedStatus;
  naicsVersion: number;
  mappingNote: string | null;
  dataset: DatasetInfo | null;
  /** Census County Business Patterns. Null when it is not in the source registry. */
  annualDataset: DatasetInfo | null;
  /** BEA GDP by industry. Null when it is not in the source registry. */
  valueAddedDataset: DatasetInfo | null;
  naics: NaicsBlock[];
}
