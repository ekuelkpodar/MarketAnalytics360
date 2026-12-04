// Shapes returned by /api/industries/[id]/observed. Shared by server and browser.

export type NaicsFit = "exact" | "partial" | "proxy";

export interface ObservedPoint {
  /** First day of the period, ISO date. */
  period: string;
  value: number;
  /** How many times the value has been revised since we first stored it. */
  revisions: number;
}

export interface ObservedSeries {
  measure: "employment" | "establishments" | "avg_weekly_wage";
  unit: string;
  frequency: "monthly" | "quarterly" | "annual";
  seasonalAdjustment: string;
  /** Date the newest value in this series was first stored. */
  latestVintage: string;
  points: ObservedPoint[];
}

export interface NaicsBlock {
  code: string;
  title: string;
  fit: NaicsFit;
  /** Ownership the series below describe, e.g. "Private". Null when there is no data. */
  ownership: string | null;
  series: ObservedSeries[];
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
  naics: NaicsBlock[];
}
