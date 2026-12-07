import { DatasetInfo } from "../observedTypes";
import {
  ChangeItem, Commodity, CompareResult, conditions, Country, CountryDetail, CountryIndustries, CountrySeries, CountryTrade, CountryValue, cyclePosition,
  formatIndicator, formatWorldPeriod, Indicator, indicatorById, INDICATORS, oldestComparable, percentChange, pickCurrent, scoreAgainst, Scorecard, ScoreRow,
  SectorProfiles, shareOf, subtractSeries, TradeSide, UNUSUAL_THRESHOLD, unusualMove, WorldOverview, WorldPoint, WorldPulse
} from "../world";
import { analogues, compareProjections, nowcast, pressureChecks } from "../insights";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const GLOBAL_DATASETS = [...new Set(INDICATORS.map((i) => i.dataset))];
const DERIVED = INDICATORS.filter((i) => i.derived);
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

export async function countryMap(db: Queryable): Promise<Map<string, Country>> {
  const { rows } = await db.query(`select iso3, name, region, income_group, is_aggregate from countries`);
  return new Map(rows.map((r) => [r.iso3, { iso3: r.iso3, name: r.name, region: r.region, incomeGroup: r.income_group, isAggregate: r.is_aggregate }]));
}

type SeriesGroup = { head: Pick<Row, "country_iso3" | "unit" | "frequency">; points: WorldPoint[] };

/**
 * One indicator's series by country. A calculated indicator is worked out from its two parts,
 * each read as known on the same date.
 */
export async function indicatorSeries(db: Queryable, indicator: Indicator, asOf: string | null, since: string, iso3s: string[] | null): Promise<SeriesGroup[]> {
  if (indicator.derived) {
    const [a, b] = await Promise.all(indicator.derived.minus.map((id) => indicatorSeries(db, indicatorById(id)!, asOf, since, iso3s)));
    const other = new Map(b.map((g) => [g.head.country_iso3, g]));
    return a.flatMap((g) => {
      const o = other.get(g.head.country_iso3);
      const points = o && o.head.frequency === g.head.frequency ? subtractSeries(g.points, o.points) : [];
      return points.length ? [{ head: { ...g.head, unit: indicator.unit }, points }] : [];
    });
  }
  const { rows } = await db.query(
    `${POINTS_SQL} where s.dataset_id = $3 and s.measure = $4 and s.country_iso3 is not null and ($5::text[] is null or s.country_iso3 = any($5))`,
    [asOf, since, indicator.dataset, indicator.id, iso3s]
  );
  return [...groupBySeries(rows as Row[]).values()];
}

const yearsAgo = (asOf: string | null, years: number) => `${Number((asOf ?? new Date().toISOString()).slice(0, 4)) - years}-01-01`;

export async function getWorldOverview(db: Queryable, indicator: Indicator, asOf: string | null): Promise<WorldOverview> {
  const [dataset, countries, groups] = await Promise.all([
    datasetInfo(db, indicator.dataset),
    countryMap(db),
    indicatorSeries(db, indicator, asOf, yearsAgo(asOf, 12), null)
  ]);
  const values: CountryValue[] = [];
  for (const { head, points } of groups) {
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
  if (!country) return { ...EMPTY_DETAIL, status: "no_data", asOf };
  const [{ rows }, datasets, sectors, scorecard, trade, industries] = await Promise.all([
    db.query(`${POINTS_SQL} where s.country_iso3 = $3 and s.dataset_id = any($4)`, [asOf, "2000-01-01", iso3, GLOBAL_DATASETS]),
    Promise.all(GLOBAL_DATASETS.map((id) => datasetInfo(db, id))),
    getSectorProfiles(db, profileName),
    getScorecard(db, country),
    getCountryTrade(db, iso3),
    getCountryIndustries(db, iso3)
  ]);
  const series: CountrySeries[] = [];
  for (const { head, points } of groupBySeries(rows as Row[]).values()) {
    const indicator = INDICATORS.find((i) => i.id === head.measure && i.dataset === head.dataset_id);
    if (indicator) series.push({ indicator, unit: head.unit, frequency: head.frequency as CountrySeries["frequency"], points });
  }
  for (const indicator of DERIVED) {
    const [a, b] = indicator.derived!.minus.map((id) => series.find((x) => x.indicator.id === id));
    const points = a && b && a.frequency === b.frequency ? subtractSeries(a.points, b.points) : [];
    if (a && points.length) series.push({ indicator, unit: indicator.unit, frequency: a.frequency, points });
  }
  series.sort((a, b) => INDICATORS.indexOf(a.indicator) - INDICATORS.indexOf(b.indicator));
  const growth = series.find((s) => s.indicator.id === "weo_gdp_growth");
  const priceSeries = series.find((s) => s.indicator.id === "weo_inflation");
  const quarterly = series.find((s) => s.indicator.id === "gdp_growth_quarterly");
  const production = series.find((s) => s.indicator.id === "industrial_production");
  return {
    status: series.length ? "ok" : "no_data",
    country,
    asOf,
    series,
    cycle: growth ? cyclePosition(growth.points) : null,
    datasets: datasets.filter((d): d is DatasetInfo => d !== null),
    conditions: conditions(series),
    pressure: country.isAggregate ? [] : pressureChecks(series, country.incomeGroup),
    analogues: growth && priceSeries ? analogues(growth.points, priceSeries.points) : null,
    projections: compareProjections(series),
    nowcast: quarterly && production ? nowcast(quarterly.points, production.points) : null,
    scorecard,
    trade,
    industries,
    sectors
  };
}

export const EMPTY_DETAIL: CountryDetail = {
  status: "no_data", country: null, asOf: null, series: [], cycle: null, datasets: [], conditions: [], pressure: [], analogues: null, projections: [], nowcast: null, scorecard: null, trade: null, industries: [], sectors: []
};

/**
 * The country's latest published values beside those of its income group (or region, when the
 * World Bank gives it no income group). Projections are left out, and a peer counts only when
 * its value is recent enough to compare.
 */
export async function getScorecard(db: Queryable, country: Country): Promise<Scorecard | null> {
  if (country.isAggregate) return null;
  const basis = country.incomeGroup ? "income group" : country.region ? "region" : null;
  if (!basis) return null;
  const group = (country.incomeGroup ?? country.region)!;
  const { rows } = await db.query(
    `select distinct on (s.id) s.measure, s.dataset_id, s.country_iso3, s.frequency, l.period_start, l.value
     from series s
     join countries c on c.iso3 = s.country_iso3 and not c.is_aggregate and ${basis === "income group" ? "c.income_group" : "c.region"} = $1
     join latest_observations l on l.series_id = s.id and l.status_code is distinct from 'forecast'
     where s.dataset_id = any($2)
     order by s.id, l.period_start desc`,
    [group, GLOBAL_DATASETS]
  );
  const byIndicator = new Map<Indicator, { iso3: string; period: string; value: number; frequency: string }[]>();
  for (const r of rows) {
    const indicator = INDICATORS.find((i) => i.id === r.measure && i.dataset === r.dataset_id && !i.derived);
    if (!indicator) continue;
    if (!byIndicator.has(indicator)) byIndicator.set(indicator, []);
    byIndicator.get(indicator)!.push({ iso3: r.country_iso3, period: iso(r.period_start), value: Number(r.value), frequency: r.frequency });
  }
  const out: ScoreRow[] = [];
  for (const [indicator, values] of byIndicator) {
    const mine = values.find((v) => v.iso3 === country.iso3);
    if (!mine) continue;
    const newest = values.map((v) => v.period).sort().pop()!;
    const cutoff = oldestComparable(newest, mine.frequency);
    if (mine.period < cutoff) continue;
    const score = scoreAgainst(mine.value, values.filter((v) => v.period >= cutoff).map((v) => v.value));
    if (score) out.push({ indicator, frequency: mine.frequency, period: mine.period, value: mine.value, ...score });
  }
  out.sort((a, b) => INDICATORS.indexOf(a.indicator) - INDICATORS.indexOf(b.indicator));
  return out.length ? { group, basis, rows: out } : null;
}

const TOP_PARTNERS = 10;

/** Goods trade as the country reported it, for the newest year on file. Shares are calculated here. */
export async function getCountryTrade(db: Queryable, iso3: string): Promise<CountryTrade | null> {
  const [partners, products, dataset] = await Promise.all([
    db.query(
      `select p.flow, p.year, p.partner_iso3, c.name, p.value_usd from trade_partners p join countries c on c.iso3 = p.partner_iso3
       where p.reporter_iso3 = $1 order by p.value_usd desc`,
      [iso3]
    ),
    db.query(`select flow, year, product_code, product_name, value_usd from trade_products where reporter_iso3 = $1 order by value_usd desc`, [iso3]),
    datasetInfo(db, "wits-trade")
  ]);
  if (products.rows.length === 0 && partners.rows.length === 0) return null;
  const year = Number((products.rows[0] ?? partners.rows[0]).year);
  const side = (flow: string): TradeSide => {
    const prod = products.rows.filter((r) => r.flow === flow && Number(r.year) === year);
    const part = partners.rows.filter((r) => r.flow === flow && Number(r.year) === year);
    const totalRow = prod.find((r) => r.product_code === "Total") ?? part.find((r) => r.partner_iso3 === "WLD");
    const total = totalRow ? Number(totalRow.value_usd) : null;
    const shares = part.filter((r) => r.partner_iso3 !== "WLD").map((r) => shareOf(Number(r.value_usd), total)).filter((v): v is number => v != null);
    return {
      total,
      topShare: shares.length ? shares[0] : null,
      topThreeShare: shares.length >= 3 ? shares[0] + shares[1] + shares[2] : null,
      partners: part.filter((r) => r.partner_iso3 !== "WLD").slice(0, TOP_PARTNERS)
        .map((r) => ({ iso3: r.partner_iso3, name: r.name, value: Number(r.value_usd), share: shareOf(Number(r.value_usd), total) })),
      products: prod.filter((r) => r.product_code !== "Total")
        .map((r) => ({ code: r.product_code, name: r.product_name, value: Number(r.value_usd), share: shareOf(Number(r.value_usd), total) }))
    };
  };
  return { year, exports: side("export"), imports: side("import"), dataset };
}

/** Employment (ILOSTAT) and value added (Eurostat) by ISIC section, each for the newest year that has a total. */
export async function getCountryIndustries(db: Queryable, iso3: string): Promise<CountryIndustries[]> {
  const { rows } = await db.query(
    `select s.dataset_id, s.measure, s.isic_code, i.title, s.unit, l.period_start, l.value, l.status_code
     from series s
     left join isic_codes i on i.code = s.isic_code
     join latest_observations l on l.series_id = s.id
     where s.country_iso3 = $1 and s.dataset_id = any($2) and (s.isic_code is null or i.level = 1)`,
    [iso3, ["ilo-employment-industry", "eurostat-industry"]]
  );
  const out: CountryIndustries[] = [];
  for (const [datasetId, measure, kind] of [
    ["ilo-employment-industry", "industry_employment", "employment"],
    ["eurostat-industry", "industry_value_added", "value_added"]
  ] as const) {
    const mine = rows.filter((r) => r.dataset_id === datasetId && (r.measure === measure || r.measure === `${measure}_total`));
    const sections = mine.filter((r) => r.isic_code);
    const period = sections.map((r) => iso(r.period_start)).sort().pop();
    if (!period) continue;
    const at = sections.filter((r) => iso(r.period_start) === period);
    const totalRow = mine.find((r) => !r.isic_code && iso(r.period_start) === period);
    const total = totalRow ? Number(totalRow.value) : null;
    out.push({
      measure: kind,
      year: Number(period.slice(0, 4)),
      unit: at[0].unit,
      total,
      rows: at.map((r) => ({ code: r.isic_code, title: r.title, value: Number(r.value), share: shareOf(Number(r.value), total), flag: r.status_code }))
        .sort((a, b) => b.value - a.value),
      dataset: await datasetInfo(db, datasetId)
    });
  }
  return out;
}

export async function getCompare(db: Queryable, indicator: Indicator, iso3s: string[], asOf: string | null): Promise<CompareResult> {
  const [dataset, countries, grouped] = await Promise.all([
    datasetInfo(db, indicator.dataset),
    countryMap(db),
    indicatorSeries(db, indicator, asOf, "2000-01-01", iso3s)
  ]);
  const series = iso3s.flatMap((code) => {
    const g = grouped.find((x) => x.head.country_iso3 === code);
    const country = countries.get(code);
    return g && country ? [{ country, unit: g.head.unit, frequency: g.head.frequency as CountrySeries["frequency"], points: g.points }] : [];
  });
  return { status: series.length ? "ok" : "no_data", indicator, dataset, asOf, series };
}

// Monthly indicators watched for unusual moves; index series are compared in percent.
const UNUSUAL_MEASURES = ["cpi_inflation", "unemployment_monthly", "industrial_production", "real_effective_exchange_rate"];
const UNUSUAL_RELATIVE = new Set(["industrial_production", "real_effective_exchange_rate"]);
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const titleCase = (key: string) => key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** What moved recently. Every item is calculated from stored values; nothing is interpreted. */
export async function getWorldPulse(db: Queryable): Promise<WorldPulse> {
  const since = yearsAgo(null, 2);
  const [countries, unusual, rates, prices, revisions, datasets] = await Promise.all([
    countryMap(db),
    db.query(`${POINTS_SQL} where s.measure = any($3) and s.country_iso3 is not null`, [null, yearsAgo(null, 12), UNUSUAL_MEASURES]),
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

  // Monthly series whose latest move is far outside their own history.
  const newestByMeasure = new Map<string, string>();
  const watched = [...groupBySeries(unusual.rows as Row[]).values()];
  for (const { head, points } of watched) {
    const last = points[points.length - 1]?.period ?? "";
    if (last > (newestByMeasure.get(head.measure) ?? "")) newestByMeasure.set(head.measure, last);
  }
  const flagged: ChangeItem[] = [];
  for (const { head, points } of watched) {
    const indicator = indicatorById(head.measure);
    const country = countries.get(head.country_iso3 ?? "");
    const move = unusualMove(points, UNUSUAL_RELATIVE.has(head.measure));
    if (!indicator || !country || !move || Math.abs(move.z) < UNUSUAL_THRESHOLD) continue;
    if (monthsBetween(move.latest.period, newestByMeasure.get(head.measure)!) > 2) continue;
    flagged.push({
      kind: "unusual",
      title: `${country.name}: ${indicator.short.toLowerCase()} ${move.change > 0 ? "rose" : "fell"} unusually fast`,
      detail: `${formatIndicator(indicator.format, move.previous.value)} to ${formatIndicator(indicator.format, move.latest.value)} in ${formatWorldPeriod(move.latest.period, head.frequency)}: ` +
        `${Math.abs(move.z).toFixed(1)} times the usual size of a monthly move in this series`,
      period: move.latest.period,
      size: Math.abs(move.z),
      countryIso3: country.iso3
    });
  }
  changes.push(...flagged.sort((a, b) => b.size - a.size).slice(0, 8));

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

  const order = { policy_rate: 0, commodity: 1, unusual: 2, revision: 3, refresh: 4 } as const;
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
