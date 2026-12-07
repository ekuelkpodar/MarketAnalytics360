import { DatasetInfo } from "./observedTypes";

export interface IsicRef { code: string; title: string }
export interface InternationalRow {
  iso3: string;
  name: string;
  year: number;
  value: number;
  /** Share of the country's total for the same measure and year, when the total is on file. */
  share: number | null;
  flag: string | null;
}
export interface InternationalTable {
  measure: "employment" | "value_added";
  scope: IsicRef;
  level: "division" | "section";
  unit: string;
  rows: InternationalRow[];
  dataset: DatasetInfo | null;
}
export interface IndustryInternational {
  status: "ok" | "unmapped" | "no_data" | "not_connected" | "error";
  /** The international (ISIC) industries the profile's NAICS codes fall in. */
  divisions: IsicRef[];
  sections: IsicRef[];
  tables: InternationalTable[];
}

/**
 * A profile can be compared abroad at division level only when all of its NAICS codes sit in
 * one ISIC division; otherwise only the section (for example all of manufacturing) is honest.
 */
export function comparableDivision(divisions: IsicRef[]): IsicRef | null {
  return divisions.length === 1 ? divisions[0] : null;
}
