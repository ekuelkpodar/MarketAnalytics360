import { SpilloverRow } from "./links";
// What-if arithmetic. Everything here is hypothetical: a stated change is pushed through
// observed trade and input-output figures with fixed, simple assumptions. None of it is a forecast.

export interface FuelRow {
  iso3: string;
  name: string;
  year: number;
  fuelExports: number;
  fuelImports: number;
  /** GDP in current US dollars for the same year; null when not on file. */
  gdp: number | null;
}
export interface FuelEffect extends FuelRow {
  netFuel: number;
  /** Change in the fuel trade balance in US dollars if prices move and volumes do not. */
  effectUsd: number;
  effectPctGdp: number | null;
}

export const FUEL_ASSUMPTIONS = [
  "The prices of all fuels (oil, gas, coal and refined products) change by the same percentage.",
  "Traded volumes stay exactly as they were in the year shown; nobody buys less, switches fuel or produces more.",
  "Only the direct effect on the goods trade balance is counted: no effect on inflation, demand, interest rates or exchange rates."
];

export function fuelShock(rows: FuelRow[], pct: number): FuelEffect[] {
  return rows
    .map((r) => {
      const netFuel = r.fuelExports - r.fuelImports;
      const effectUsd = (netFuel * pct) / 100;
      return { ...r, netFuel, effectUsd, effectPctGdp: r.gdp ? (effectUsd / r.gdp) * 100 : null };
    })
    .sort((a, b) => (b.effectPctGdp ?? -Infinity) - (a.effectPctGdp ?? -Infinity));
}

export interface MarketRow {
  iso3: string;
  name: string;
  year: number;
  exportsToMarket: number;
  totalExports: number | null;
  gdp: number | null;
}
export interface MarketEffect extends MarketRow {
  shareOfExports: number | null;
  shareOfGdp: number | null;
  /** Lost sales in US dollars if exports to the market fall by the stated percentage. */
  lossUsd: number;
  lossPctGdp: number | null;
}

export const MARKET_ASSUMPTIONS = [
  "Goods exports to the chosen market fall by the stated percentage, for whatever reason (a tariff, a slump, a ban); the link from a tariff rate to lost sales is not modelled.",
  "Exporters do not redirect the goods elsewhere, and nothing else changes.",
  "Exports are counted at full sales value, which overstates the effect on GDP: part of that value is imported inputs.",
  "Services trade and goods routed through third countries are not counted."
];

export function marketShock(rows: MarketRow[], dropPct: number): MarketEffect[] {
  return rows
    .map((r) => {
      const lossUsd = (r.exportsToMarket * dropPct) / 100;
      return {
        ...r,
        shareOfExports: r.totalExports ? (r.exportsToMarket / r.totalExports) * 100 : null,
        shareOfGdp: r.gdp ? (r.exportsToMarket / r.gdp) * 100 : null,
        lossUsd,
        lossPctGdp: r.gdp ? (lossUsd / r.gdp) * 100 : null
      };
    })
    .sort((a, b) => (b.lossPctGdp ?? -Infinity) - (a.lossPctGdp ?? -Infinity));
}

export const INPUT_ASSUMPTIONS = [
  "Industries buy inputs in the same proportions as in the benchmark year of the table; nobody substitutes or economises.",
  "Every industry passes the whole of a cost increase on in its price, so it reaches the industries that buy from it.",
  "The price of each product moves with the cost of the industry that mainly makes it.",
  "Wages, profits and import prices other than the shocked product do not react. The result is a cost exposure, not a prediction of prices."
];

export interface InputEffect {
  code: string;
  /** Percent rise in the industry's cost per unit of output from buying the product directly. */
  direct: number;
  /** Direct plus what arrives through suppliers that use the product themselves. */
  total: number;
}

/**
 * Push a price change in one product through an input-output table.
 * `shares.get(industry).get(product)` is the product's cost per dollar of the industry's output.
 * Returns the percent change in unit cost for each industry.
 */
export function propagateCost(shares: Map<string, Map<string, number>>, product: string, pct: number, rounds = 40): InputEffect[] {
  let price = new Map<string, number>([[product, pct]]);
  for (let i = 0; i < rounds; i++) {
    const next = new Map<string, number>([[product, pct]]);
    let moved = 0;
    for (const [industry, inputs] of shares) {
      if (industry === product) continue; // the shocked product's price is the assumption
      let cost = 0;
      for (const [input, share] of inputs) cost += share * (price.get(input) ?? 0);
      next.set(industry, cost);
      moved = Math.max(moved, Math.abs(cost - (price.get(industry) ?? 0)));
    }
    price = next;
    if (moved < 1e-9) break;
  }
  return [...shares.keys()]
    .filter((industry) => industry !== product)
    .map((industry) => ({ code: industry, direct: (shares.get(industry)!.get(product) ?? 0) * pct, total: price.get(industry) ?? 0 }))
    .sort((a, b) => b.total - a.total);
}

export type ScenarioStatus = "ok" | "no_data" | "not_connected" | "error";
export interface ScenarioSource { name: string; attribution: string; url: string; lastSuccess: string | null }
export interface ScenarioOptions {
  status: ScenarioStatus;
  markets: { iso3: string; name: string }[];
  products: { code: string; title: string }[];
}
export interface FuelScenario { status: ScenarioStatus; pct: number; rows: FuelEffect[]; sources: ScenarioSource[] }
export interface MarketScenario {
  status: ScenarioStatus;
  pct: number;
  market: { iso3: string; name: string } | null;
  rows: MarketEffect[];
  /** The same fall followed one step further: economies ranked by what they lose when the first-round losers import less. */
  spillover: SpilloverRow[];
  sources: ScenarioSource[];
}
export interface InputScenario {
  status: ScenarioStatus;
  pct: number;
  year: number | null;
  product: { code: string; title: string } | null;
  rows: (InputEffect & { title: string })[];
  industries: number;
  sources: ScenarioSource[];
}
