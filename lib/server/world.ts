import { DatasetInfo } from "../observedTypes";
import {
  ChangeItem, Commodity, CompareResult, Country, CountryDetail, CountrySeries, CountryValue, cyclePosition, formatIndicator, formatWorldPeriod,
  Indicator, indicatorById, INDICATORS, oldestComparable, percentChange, pickCurrent, SectorProfiles, WorldOverview, WorldPoint, WorldPulse
} from "../world";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const GLOBAL_DATASETS = [...new Set(INDICATORS.map((i) => i.dataset))];
const COMMODITY_DATASET = "wb-commodities";

/** Accepts only a plain ISO date; anything else means "latest". */
export function parseAsOf(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

type Row = {
  series_id: string; country_iso3: string | null; key: string; name: string; unit: string; frequency: string; measure: string; dataset_id: string;
  period_start: Date | string; value: string | number; status_code: string | null; revisions: string | number;
};

/**
 * Values as they were known on a date: for each period, the newest published version first seen
 * on or before that date. With no date, the newest version on file.
 */
const POINTS_SQL = `
  select s.id as series_id, s.country_iso3, s.key, s.name, s.unit, s.frequency, s.measure, s.dataset_id,
         o.period_start, o.value, o.status_code, o.revisions
  from series s
  join lateral (
    select distinct on (period_start) period_start, value, status_code,
           count(*) over (partition by period_start) - 1 as revisions
    from observations
    where series_id = s.id and ($1::date is null or vintage <= $1::date) and period_start >= $2::date
    order by period_start, vintage desc
  ) o on true`;

const toPoint = (r: Row): WorldPoint => ({
  period: iso(r.period_start),
  value: Number(r.value),
  revisions: Number(r.revisions),
  ...(r.status_code === "forecast" ? { forecast: true } : {})
});

function groupBySeries(rows: Row[]): Map<string, { head: Row; points: WorldPoint[] }> {
  const out = new Map<string, { head: Row; points: WorldPoint[] }>();
  for (const r of rows) {
    const id = String(r.series_id);
    if (!out.has(id)) out.set(id, { head: r, points: [] });
    out.get(id)!.points.push(toPoint(r));
  }
  for (const s of out.values()) s.points.sort((a, b) => a.period.localeCompare(b.period));
  return out;
}

async function countryMap(db: Queryable): Promise<Map<string, Country>> {
  const { rows } = await db.query(`select iso3, name, region, income_group, is_aggregate from countries`);
  return new Map(rows.map((r) => [r.iso3, { iso3: r.iso3, name: r.name, region: r.region, incomeGroup: r.income_group, isAggregate: r.is_aggregate }]));
}

const yearsAgo = (asOf: string | null, years: number) => `${Number((asOf ?? new Date().toISOString()).slice(0, 4)) - years}-01-01`;

export async function getWorldOverview(db: Queryable, indicator: Indicator, asOf: string | null): Promise<WorldOverview> {
  const [dataset, countries, { rows }] = await Promise.all([
    datasetInfo(db, indicator.dataset),
    countryMap(db),
    db.query(`${POINTS_SQL} where s.dataset_id = $3 and s.measure = $4 and s.country_iso3 is not null`, [asOf, yearsAgo(asOf, 12), indicator.dataset, indicator.id])
  ]);
  const values: CountryValue[] = [];
  for (const { head, points } of groupBySeries(rows as Row[]).values()) {
    const country = countries.get(head.country_iso3!);
    const picked = pickCurrent(points, indicator.infoState);
    if (!country || !picked) continue;
    const end = points.indexOf(picked.current);
    values.push({ ...country, unit: head.unit, frequency: head.frequency as CountryValue["frequency"], ...picked, recent: points.slice(Math.max(0, end - 23), end + 1) });
  }
  values.sort((a, b) => a.name.localeCompare(b.name));
  // A value from many years ago is not comparable with this year's, so it is listed apart rather than drawn.
  const newest = values.map((v) => v.current.period).sort().pop();
  const cutoff = newest ? oldestComparable(newest, values[0].frequency) : "";
  const fresh = values.filter((v) => v.current.period >= cutoff);
  return {
    status: values.length ? "ok" : "no_data",
    indicator,
    dataset,
    asOf,
    countries: fresh.filter((v) => !v.isAggregate),
    aggregates: fresh.filter((v) => v.isAggregate),
    outdated: values.filter((v) => !v.isAggregate && v.current.period < cutoff).map((v) => ({ iso3: v.iso3, name: v.name, period: v.current.period }))
  };
}

const broadSector = (isic: string): SectorProfiles["sector"] => {
  const division = Number(isic.slice(0, 2));
  return division <= 3 ? "agriculture" : division <= 43 ? "industry" : "services";
};

/** Industry profiles grouped by broad sector, through NAICS 2022 and the Census link to ISIC Rev. 4. */
export async function getSectorProfiles(db: Queryable, profileName: (id: string) => string | null): Promise<SectorProfiles[]> {
  const { rows } = await db.query(
    `select m.industry_id, l.isic_code, count(*) as links
     from industry_naics m
     join naics_codes d on d.version = m.naics_version and d.level = 6 and d.code like m.naics_code || '%'
     join naics_isic l on l.naics_version = d.version and l.naics_code = d.code
     where m.naics_version = 2022 group by 1, 2`
  );
  const tally = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const t = tally.get(r.industry_id) ?? {};
    const sector = broadSector(r.isic_code);
    t[sector] = (t[sector] ?? 0) + Number(r.links);
    tally.set(r.industry_id, t);
  }
  const out: SectorProfiles[] = (["agriculture", "industry", "services"] as const).map((sector) => ({ sector, profiles: [] }));
  for (const [id, t] of tally) {
    const name = profileName(id);
    if (!name) continue;
    const sector = Object.entries(t).sort((a, b) => b[1] - a[1])[0][0];
    out.find((s) => s.sector === sector)!.profiles.push({ id, name });
  }
  out.forEach((s) => s.profiles.sort((a, b) => a.name.localeCompare(b.name)));
  return out;
}

export async function getCountryDetail(db: Queryable, iso3: string, asOf: string | null, profileName: (id: string) => string | null): Promise<CountryDetail> {
  const countries = await countryMap(db);
  const country = countries.get(iso3) ?? null;
  if (!country) return { status: "no_data", country: null, asOf, series: [], cycle: null, datasets: [], sectors: [] };
  const [{ rows }, datasets, sectors] = await Promise.all([
    db.query(`${POINTS_SQL} where s.country_iso3 = $3 and s.dataset_id = any($4)`, [asOf, "2000-01-01", iso3, GLOBAL_DATASETS]),
    Promise.all(GLOBAL_DATASETS.map((id) => datasetInfo(db, id))),
    getSectorProfiles(db, profileName)
  ]);
  const series: CountrySeries[] = [];
  for (const { head, points } of groupBySeries(rows as Row[]).values()) {
    const indicator = INDICATORS.find((i) => i.id === head.measure && i.dataset === head.dataset_id);
    if (indicator) series.push({ indicator, unit: head.unit, frequency: head.frequency as CountrySeries["frequency"], points });
  }
  series.sort((a, b) => INDICATORS.indexOf(a.indicator) - INDICATORS.indexOf(b.indicator));
  const growth = series.find((s) => s.indicator.id === "weo_gdp_growth");
  return {
    status: series.length ? "ok" : "no_data",
    country,
    asOf,
    series,
    cycle: growth ? cyclePosition(growth.points) : null,
    datasets: datasets.filter((d): d is DatasetInfo => d !== null),
    sectors
  };
}

export async function getCompare(db: Queryable, indicator: Indicator, iso3s: string[], asOf: string | null): Promise<CompareResult> {
  const [dataset, countries, { rows }] = await Promise.all([
    datasetInfo(db, indicator.dataset),
    countryMap(db),
    db.query(`${POINTS_SQL} where s.dataset_id = $3 and s.measure = $4 and s.country_iso3 = any($5)`, [asOf, "2000-01-01", indicator.dataset, indicator.id, iso3s])
  ]);
  const grouped = [...groupBySeries(rows as Row[]).values()];
  const series = iso3s.flatMap((code) => {
    const g = grouped.find((x) => x.head.country_iso3 === code);
    const country = countries.get(code);
    return g && country ? [{ country, unit: g.head.unit, frequency: g.head.frequency as CountrySeries["frequency"], points: g.points }] : [];
  });
  return { status: series.length ? "ok" : "no_data", indicator, dataset, asOf, series };
}

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const titleCase = (key: string) => key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** What moved recently. Every item is calculated from stored values; nothing is interpreted. */
export async function getWorldPulse(db: Queryable): Promise<WorldPulse> {
  const since = yearsAgo(null, 2);
  const [countries, rates, prices, revisions, datasets] = await Promise.all([
    countryMap(db),
    db.query(`${POINTS_SQL} where s.dataset_id = 'bis-policy-rates'`, [null, since]),
    db.query(`${POINTS_SQL} where s.dataset_id = $3`, [null, since, COMMODITY_DATASET]),
    db.query(
      `select s.dataset_id, s.measure, s.name, s.country_iso3, s.frequency, l.period_start, l.value, l.vintage, p.value as before
       from latest_observations l
       join series s on s.id = l.series_id
       join lateral (select value from observations where series_id = l.series_id and period_start = l.period_start and vintage < l.vintage
                     order by vintage desc limit 1) p on true
       where l.vintage_count > 1 and l.vintage >= current_date - 60 and s.dataset_id = any($1) and p.value <> l.value
       order by abs(l.value - p.value) / nullif(abs(p.value), 0) desc nulls last limit 12`,
      [[...GLOBAL_DATASETS, COMMODITY_DATASET]]
    ),
    Promise.all([...GLOBAL_DATASETS, COMMODITY_DATASET].map((id) => datasetInfo(db, id)))
  ]);
  const changes: ChangeItem[] = [];

  const rateSeries = [...groupBySeries(rates.rows as Row[]).values()];
  const newestRate = rateSeries.map((s) => s.points[s.points.length - 1]?.period ?? "").sort().pop() ?? "";
  for (const { head, points } of rateSeries) {
    const [prev, last] = points.slice(-2);
    const country = countries.get(head.country_iso3 ?? "");
    // Only moves in the newest two months on file count as recent.
    if (!prev || !last || !country || prev.value === last.value || monthsBetween(last.period, newestRate) > 1) continue;
    const move = last.value - prev.value;
    changes.push({
      kind: "policy_rate",
      title: `${country.name}: policy rate ${move > 0 ? "raised" : "cut"} to ${formatIndicator("rate", last.value)}`,
      detail: `From ${formatIndicator("rate", prev.value)} (${move > 0 ? "+" : "−"}${Math.abs(move).toFixed(2)} points), end of ${formatWorldPeriod(last.period, "monthly")}`,
      period: last.period,
      size: Math.abs(move),
      countryIso3: country.iso3
    });
  }

  const commodities: Commodity[] = [];
  for (const { head, points } of groupBySeries(prices.rows as Row[]).values()) {
    const latest = points[points.length - 1];
    if (!latest) continue;
    const before = (months: number) => {
      const d = new Date(`${latest.period}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - months);
      return points.find((p) => p.period === d.toISOString().slice(0, 10))?.value;
    };
    commodities.push({
      key: head.key,
      name: head.name || titleCase(head.key),
      unit: head.unit,
      latest,
      monthChange: percentChange(before(1), latest.value),
      yearChange: percentChange(before(12), latest.value),
      recent: points.slice(-24)
    });
  }
  commodities.sort((a, b) => a.name.localeCompare(b.name));
  const newest = commodities.map((c) => c.latest.period).sort().pop();
  for (const c of commodities) {
    if (c.monthChange == null || c.latest.period !== newest || Math.abs(c.monthChange) < 5) continue;
    changes.push({
      kind: "commodity",
      title: `${c.name}: ${c.monthChange > 0 ? "up" : "down"} ${Math.abs(c.monthChange).toFixed(1)}% in a month`,
      detail: `${formatIndicator("price", c.latest.value)} ${c.unit} in ${formatWorldPeriod(c.latest.period, "monthly")}`,
      period: c.latest.period,
      size: Math.abs(c.monthChange)
    });
  }

  for (const r of revisions.rows) {
    const indicator = indicatorById(r.measure);
    const place = countries.get(r.country_iso3 ?? "")?.name;
    const fmt = (v: number) => (indicator ? formatIndicator(indicator.format, v) : formatIndicator("price", v));
    changes.push({
      kind: "revision",
      title: `${[place, indicator?.short ?? r.name].filter(Boolean).join(": ")} revised for ${formatWorldPeriod(iso(r.period_start), r.frequency)}`,
      detail: `${fmt(Number(r.before))} became ${fmt(Number(r.value))}, first seen ${iso(r.vintage)}`,
      period: iso(r.period_start),
      size: Math.abs(Number(r.value) - Number(r.before)),
      ...(r.country_iso3 ? { countryIso3: r.country_iso3 } : {})
    });
  }

  const order = { policy_rate: 0, commodity: 1, revision: 2, refresh: 3 } as const;
  changes.sort((a, b) => order[a.kind] - order[b.kind] || (b.period ?? "").localeCompare(a.period ?? "") || b.size - a.size);
  const known = datasets.filter((d): d is DatasetInfo => d !== null);
  return {
    status: known.some((d) => d.lastSuccess) ? "ok" : "no_data",
    changes,
    commodities,
    commodityDataset: known.find((d) => d.id === COMMODITY_DATASET) ?? null,
    datasets: known
  };
}
