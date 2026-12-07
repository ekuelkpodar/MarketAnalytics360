import { buildEvidence, buildWorldEvidence, Evidence } from "../evidence";
import { indicatorById } from "../world";
import { Queryable } from "./db";
import { getIndustryObserved } from "./industrySeries";
import { getIndustryLinkages } from "./linkages";
import { getCompare, getCountryDetail, getWorldPulse } from "./world";

const MACRO: [string, string[]][] = [
  ["weo_gdp_growth", ["WLD", "USA", "CHN", "EMU"]],
  ["weo_inflation", ["WLD", "USA"]],
  ["policy_rate", ["USA", "EMU"]]
];

/**
 * Facts for the model about one industry and the wider economy, read from the database.
 * Each part is optional: a part that fails or has no data is left out, never replaced.
 */
export async function collectEvidence(db: Queryable, industryId: string): Promise<Evidence[]> {
  const quiet = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
  const [observed, linkages, pulse, ...macro] = await Promise.all([
    quiet(getIndustryObserved(db, industryId)),
    quiet(getIndustryLinkages(db, industryId)),
    quiet(getWorldPulse(db)),
    ...MACRO.map(([id, countries]) => quiet(getCompare(db, indicatorById(id)!, countries, null)))
  ]);
  return buildEvidence({ observed, linkages, pulse, macro: macro.filter((m) => m !== null) });
}

/** Facts for the model about up to five countries. A country that fails or has no data is left out. */
export async function collectWorldEvidence(db: Queryable, iso3s: string[]): Promise<Evidence[]> {
  const details = await Promise.all(iso3s.slice(0, 5).map((iso3) => getCountryDetail(db, iso3, null, () => null).catch(() => null)));
  return buildWorldEvidence(details.filter((d) => d !== null));
}
