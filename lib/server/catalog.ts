import { CatalogDataset, DataCatalog } from "../catalog";
import { INDICATORS } from "../world";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

const iso = (d: Date | string | null) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/** What is on file: every indicator with its reach, every dataset with its freshness, and how much each country has. */
export async function getDataCatalog(db: Queryable): Promise<DataCatalog> {
  const datasets = [...new Set(INDICATORS.map((i) => i.dataset)), "wb-commodities", "wits-trade", "ilo-employment-industry", "eurostat-industry", "bea-io-use"];
  const [reach, counts, coverage, infos] = await Promise.all([
    db.query(
      `select s.dataset_id, s.measure, min(s.frequency) as frequency, count(distinct s.country_iso3) filter (where not c.is_aggregate) as countries,
              max(o.period_start) filter (where o.status_code is distinct from 'forecast') as latest
       from series s join countries c on c.iso3 = s.country_iso3 join observations o on o.series_id = s.id
       where s.dataset_id = any($1) group by 1, 2`,
      [datasets]
    ),
    db.query(`select dataset_id, count(*) as series from series where dataset_id = any($1) group by 1`, [datasets]),
    db.query(
      `select c.iso3, c.name, c.region,
              (select count(distinct (s.dataset_id, s.measure)) from series s
               where s.country_iso3 = c.iso3 and s.dataset_id = any($1) and s.isic_code is null and s.measure <> all($2)
                 and exists (select 1 from observations o where o.series_id = s.id)) as indicators,
              exists (select 1 from trade_products t where t.reporter_iso3 = c.iso3) as trade,
              exists (select 1 from series s where s.country_iso3 = c.iso3 and s.isic_code is not null) as industries
       from countries c where not c.is_aggregate order by c.name`,
      [datasets, ["industry_employment_total", "industry_value_added_total"]]
    ),
    Promise.all(datasets.map((id) => datasetInfo(db, id)))
  ]);
  const seriesCount = new Map(counts.rows.map((r) => [r.dataset_id, Number(r.series)]));
  const known: CatalogDataset[] = infos.flatMap((d) => {
    if (!d) return [];
    const due = d.lastSuccess ? new Date(new Date(d.lastSuccess).getTime() + d.staleAfterDays * 86_400_000).toISOString().slice(0, 10) : null;
    return [{ ...d, dueBy: due, series: seriesCount.get(d.id) ?? 0 }];
  });
  const indicators = INDICATORS.map((indicator) => {
    // A calculated indicator reaches the countries that have both of its parts; that is not counted here.
    const r = indicator.derived ? undefined : reach.rows.find((x) => x.dataset_id === indicator.dataset && x.measure === indicator.id);
    return { indicator, frequency: r?.frequency ?? null, countries: r ? Number(r.countries) : 0, latest: iso(r?.latest ?? null) };
  });
  const rows = coverage.rows.map((r) => ({ iso3: r.iso3, name: r.name, region: r.region, indicators: Number(r.indicators), trade: r.trade, industries: r.industries }));
  return { status: known.some((d) => d.lastSuccess) ? "ok" : "no_data", indicators, datasets: known, coverage: rows };
}
