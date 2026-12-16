import { buildEvidence, buildWorldEvidence, Evidence } from "../evidence";
import { indicatorById } from "../world";
import { buildResearchEvidence } from "../researchEvidence";
import { getIndustryResearch, getUsRegimes, industryList, referenceSpecs, runPortfolios } from "./research";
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

/** Research-engine outputs for the model: U.S. regimes, optionally one industry, and simulated portfolios. */
export async function collectResearchEvidence(db: Queryable, industryId: string | null): Promise<Evidence[]> {
  const quiet = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
  const [us, industry, portfolios] = await Promise.all([
    quiet(getUsRegimes(db)),
    industryId ? quiet(getIndustryResearch(db, industryList()).then((r) => r.rows.find((x) => x.industryId === industryId) ?? null)) : Promise.resolve(null),
    quiet(runPortfolios(db, referenceSpecs().filter((s) => ["dragon", "equity", "sixty_forty", "permanent"].includes(s.id))))
  ]);
  return buildResearchEvidence({ us, industry, portfolios });
}
