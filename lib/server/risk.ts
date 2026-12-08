import { pressureChecks } from "../insights";
import { DatasetInfo } from "../observedTypes";
import { RISK_INDICATORS, RiskMap, riskRow, sortRisk } from "../risk";
import { CountrySeries, indicatorById } from "../world";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";
import { countryMap, indicatorSeries } from "./world";

/** The pressure checks for every economy with enough figures on file. */
export async function getRiskMap(db: Queryable): Promise<RiskMap> {
  const since = `${new Date().getUTCFullYear() - 8}-01-01`;
  const indicators = RISK_INDICATORS.map((id) => indicatorById(id)!);
  const [countries, ...groups] = await Promise.all([countryMap(db), ...indicators.map((i) => indicatorSeries(db, i, null, since, null))]);
  const byCountry = new Map<string, CountrySeries[]>();
  groups.forEach((list, i) => {
    for (const g of list) {
      const iso3 = g.head.country_iso3!;
      byCountry.set(iso3, [...(byCountry.get(iso3) ?? []), { indicator: indicators[i], unit: g.head.unit, frequency: g.head.frequency as CountrySeries["frequency"], points: g.points }]);
    }
  });
  const rows = [...byCountry.entries()].flatMap(([iso3, series]) => {
    const country = countries.get(iso3);
    const row = country && !country.isAggregate ? riskRow(country, series) : null;
    return row ? [row] : [];
  });
  const datasets = (await Promise.all([...new Set(indicators.map((i) => i.dataset))].map((id) => datasetInfo(db, id)))).filter((d): d is DatasetInfo => d !== null);
  return {
    status: rows.length ? "ok" : "no_data",
    columns: pressureChecks([]).map((c) => ({ id: c.id, label: c.label, rule: c.rule })),
    rows: sortRisk(rows), datasets
  };
}
