import { DatasetInfo } from "../observedTypes";
import { breadth, BreadthLine, CountrySeriesLite, cyclePoints, Headline, medianLatest, policyTracker, regionRows, WorldSummary } from "../overview";
import { indicatorById, percentChange } from "../world";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";
import { countryMap, getWorldPulse, indicatorSeries } from "./world";

const BREADTH_YEARS = 12;

const BREADTH: { id: string; indicator: string; label: string; detail: string; lag: number; test: (now: number, then: number) => boolean }[] = [
  { id: "inflation_rising", indicator: "cpi_inflation", label: "Inflation higher than a year earlier", detail: "Consumer price inflation above its rate twelve months before.", lag: 12, test: (a, b) => a > b },
  { id: "rates_cut", indicator: "policy_rate", label: "Policy rate lower than six months earlier", detail: "Central banks that have cut over the past six months.", lag: 6, test: (a, b) => a < b },
  { id: "rates_raised", indicator: "policy_rate", label: "Policy rate higher than six months earlier", detail: "Central banks that have raised over the past six months.", lag: 6, test: (a, b) => a > b },
  { id: "output_falling", indicator: "gdp_growth_quarterly", label: "Output fell in the quarter", detail: "Real GDP lower than in the previous quarter.", lag: 0, test: (a) => a < 0 },
  { id: "unemployment_rising", indicator: "unemployment_monthly", label: "Unemployment higher than a year earlier", detail: "Unemployment rate above its level twelve months before.", lag: 12, test: (a, b) => a > b },
  { id: "leading_below", indicator: "leading_indicator", label: "Leading indicator below trend", detail: "OECD composite leading indicator under 100, its long-term trend.", lag: 0, test: (a) => a < 100 }
];

/** One screen on the state of the world economy, worked out from what is on file. */
export async function getWorldSummary(db: Queryable): Promise<WorldSummary> {
  const now = new Date();
  const since = `${now.getUTCFullYear() - BREADTH_YEARS - 1}-01-01`;
  const ids = ["weo_gdp_growth", "weo_inflation", "weo_unemployment", "policy_rate", "cpi_inflation", "gdp_growth_quarterly", "unemployment_monthly", "leading_indicator", "bond_yield_10y", "financial_stress"];
  const [countries, pulse, ...raw] = await Promise.all([
    countryMap(db),
    getWorldPulse(db),
    ...ids.map((id) => indicatorSeries(db, indicatorById(id)!, null, since, null))
  ]);
  const by = new Map<string, { all: CountrySeriesLite[]; economies: CountrySeriesLite[] }>();
  ids.forEach((id, i) => {
    const all = raw[i].flatMap((g) => {
      const c = countries.get(g.head.country_iso3 ?? "");
      return c ? [{ iso3: c.iso3, name: c.name, region: c.region, aggregate: c.isAggregate, points: g.points }] : [];
    });
    by.set(id, { all, economies: all.filter((s) => !s.aggregate) });
  });
  const economies = (id: string) => by.get(id)!.economies;
  const world = (id: string) => by.get(id)!.all.find((s) => s.iso3 === "WLD");

  const headlines: Headline[] = [];
  let outlookYear: number | null = null;
  for (const [id, label] of [["weo_gdp_growth", "World growth"], ["weo_inflation", "World inflation"]] as const) {
    const s = world(id);
    const index = s ? s.points.findIndex((p) => p.forecast) : -1;
    if (!s || index < 1) continue;
    const current = s.points[index];
    const before = s.points[index - 1];
    outlookYear = Number(current.period.slice(0, 4));
    headlines.push({
      id, label, value: current.value, format: "percent", period: current.period, frequency: "annual",
      previous: { value: before.value, label: `in ${before.period.slice(0, 4)}` },
      note: "IMF projection for the year in progress", state: "forecast", indicator: id
    });
  }
  for (const [id, label, format, note] of [
    ["policy_rate", "Typical policy rate", "rate", "Middle value across central banks"],
    ["cpi_inflation", "Typical inflation", "percent", "Middle value across economies, latest month"],
    ["bond_yield_10y", "Typical ten-year yield", "rate", "Middle value across economies with a bond market on file"]
  ] as const) {
    const m = medianLatest(economies(id));
    if (!m) continue;
    headlines.push({
      id, label, value: m.value, format, period: m.period, frequency: "monthly",
      previous: m.before == null ? null : { value: m.before, label: "a year earlier" },
      note: `${note} (${m.count})`, state: "derived", indicator: id
    });
  }
  // Market stress is published for a few large areas only, so the United States and the euro area are shown rather than a median.
  const stress = (iso3: string) => by.get("financial_stress")!.all.find((s) => s.iso3 === iso3)?.points.filter((p) => !p.forecast) ?? [];
  const us = stress("USA");
  const euro = stress("EMU");
  if (us.length) {
    const last = us[us.length - 1];
    const before = us.find((p) => p.period === `${Number(last.period.slice(0, 4)) - 1}${last.period.slice(4)}`);
    const peak = us.reduce((a, b) => (b.value > a.value ? b : a));
    headlines.push({
      id: "financial_stress", label: "Market stress, United States", value: Number(last.value.toFixed(3)), format: "number", period: last.period, frequency: "monthly",
      previous: before ? { value: Number(before.value.toFixed(3)), label: "a year earlier" } : null,
      note: `ECB indicator, 0 is calm and 1 extreme${euro.length ? `; euro area ${euro[euro.length - 1].value.toFixed(3)}` : ""}; highest since ${us[0].period.slice(0, 4)} was ${peak.value.toFixed(2)} in ${peak.period.slice(0, 4)}`,
      state: "observed", indicator: "financial_stress"
    });
  }
  const oil = pulse.commodities.find((c) => c.key === "crude_oil_brent");
  if (oil) {
    headlines.push({
      id: "oil", label: "Oil price, Brent", value: oil.latest.value, format: "price", period: oil.latest.period, frequency: "monthly",
      previous: oil.yearChange == null ? null : { value: oil.latest.value / (1 + oil.yearChange / 100), label: "a year earlier" },
      note: `${oil.unit}${oil.yearChange == null ? "" : `, ${percentChange(oil.latest.value / (1 + oil.yearChange / 100), oil.latest.value)!.toFixed(0)}% on a year earlier`}`,
      state: "observed", indicator: null
    });
  }

  const from = `${now.getUTCFullYear() - BREADTH_YEARS}-01-01`;
  const lines: BreadthLine[] = BREADTH.flatMap((b) => {
    const points = breadth(economies(b.indicator), b.lag, b.test, from);
    return points.length ? [{ id: b.id, label: b.label, detail: b.detail, frequency: b.indicator === "gdp_growth_quarterly" ? ("quarterly" as const) : ("monthly" as const), points }] : [];
  });

  const year = outlookYear;
  const regions = year ? regionRows({ growth: economies("weo_gdp_growth"), inflation: economies("weo_inflation"), unemployment: economies("weo_unemployment"), policy: economies("policy_rate"), year }) : [];
  const cycle = year ? cyclePoints(economies("weo_gdp_growth"), economies("weo_inflation"), year) : [];
  const datasets = (await Promise.all([...new Set(ids.map((id) => indicatorById(id)!.dataset)), "wb-commodities"].map((id) => datasetInfo(db, id)))).filter((d): d is DatasetInfo => d !== null);

  // The ten most notable changes, plus other kinds of change that a run of policy moves would otherwise crowd out.
  const top = pulse.changes.slice(0, 10);
  const changes = [...top, ...pulse.changes.filter((c) => c.kind !== "policy_rate" && !top.includes(c)).slice(0, 6)];

  return {
    status: headlines.length || lines.length ? "ok" : "no_data",
    headlines, breadth: lines, regions, cycle: { year, points: cycle }, policy: policyTracker(by.get("policy_rate")!.all), changes, datasets
  };
}
