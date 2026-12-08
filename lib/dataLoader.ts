import industriesRaw from "../data/industries.json";
import demographicsRaw from "../data/demographics.json";
import macroRaw from "../data/macro.json";
import indicatorsRaw from "../data/indicators.json";
import risksRaw from "../data/risks.json";
import trendsRaw from "../data/trends.json";
import scenariosRaw from "../data/scenarios.json";
import playersRaw from "../data/players.json";
import valueChainsRaw from "../data/valueChains.json";
import {
  DemographicsProfile,
  IndicatorSet,
  Industry,
  IndustryDataBundle,
  MacroEnvironment,
  Region,
  RiskOpportunityProfile
} from "./domainTypes";
import { PlayerProfile, Scenario, Trend, ValueChainMap } from "./advancedTypes";
import {
  demographicsSchema,
  indicatorSetSchema,
  industrySchema,
  macroSchema,
  parseDataset,
  playerProfileSchema,
  riskProfileSchema,
  scenarioSchema,
  trendSchema,
  valueChainMapSchema
} from "./schemas";

// Every dataset is validated once at load. A malformed file fails the build and the tests
// instead of rendering a half-broken panel.
const industries: Industry[] = parseDataset("industries", industrySchema, industriesRaw);
const demographics: DemographicsProfile[] = parseDataset("demographics", demographicsSchema, demographicsRaw);
const macro: MacroEnvironment[] = parseDataset("macro", macroSchema, macroRaw);
const indicators: IndicatorSet[] = parseDataset("indicators", indicatorSetSchema, indicatorsRaw);
const risks: RiskOpportunityProfile[] = parseDataset("risks", riskProfileSchema, risksRaw);
const trends: Trend[] = parseDataset("trends", trendSchema, trendsRaw);
const scenarios: Scenario[] = parseDataset("scenarios", scenarioSchema, scenariosRaw);
const players: PlayerProfile[] = parseDataset("players", playerProfileSchema, playersRaw);
const valueChains: ValueChainMap[] = parseDataset("valueChains", valueChainMapSchema, valueChainsRaw);

export function getIndustriesList(): Industry[] {
  return industries;
}

/**
 * Returns what is actually on file for an industry. Sections with no data are `null`;
 * nothing is filled in with generic placeholder values.
 */
export function getIndustryData(industryId: string): IndustryDataBundle | undefined {
  const industry = industries.find((i) => i.id === industryId);
  if (!industry) return undefined;

  return {
    industry,
    demographics: demographics.find((d) => d.industryId === industryId) ?? null,
    macro: macro.find((m) => m.industryId === industryId) ?? null,
    indicators: indicators.find((m) => m.industryId === industryId) ?? null,
    riskProfile: risks.find((r) => r.industryId === industryId) ?? null
  };
}

export const BUNDLE_SECTIONS = ["demographics", "macro", "indicators", "riskProfile"] as const;
export type BundleSection = (typeof BUNDLE_SECTIONS)[number];

/** Which optional sections are missing for an industry. */
export function missingSections(bundle: IndustryDataBundle): BundleSection[] {
  return BUNDLE_SECTIONS.filter((key) => bundle[key] === null);
}

export function getTrends(): Trend[] {
  return trends;
}

export function getScenarios(): Scenario[] {
  return scenarios;
}

export function getPlayersByIndustry(industryId: string): PlayerProfile | undefined {
  return players.find((p) => p.industryId === industryId);
}

export function getValueChainMap(industryId: string): ValueChainMap | undefined {
  return valueChains.find((v) => v.industryId === industryId);
}

export function listRegions(): Region[] {
  return ["Global", "North America", "Europe", "Asia-Pacific", "Latin America", "Africa"];
}
