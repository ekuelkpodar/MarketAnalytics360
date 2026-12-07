import { AnnualBlock, BeaIndustry, ConcordanceLink, DatasetInfo, IndustryObserved, NaicsBlock, ObservedSeries, ValueAddedBlock } from "../observedTypes";
import { Queryable } from "./db";

const DATASET_ID = "bls-qcew";
const NAICS_VERSION = 2022;
const MEASURES = ["employment", "establishments", "avg_weekly_wage"] as const;
const ANNUAL_DATASET_ID = "census-cbp";
const ANNUAL_MEASURES = ["establishments", "employment_mid_march", "annual_payroll"] as const;
const VALUE_ADDED_DATASET_ID = "bea-gdp-by-industry";
const BEA_DEPTH: Record<string, number> = { sector: 0, summary: 1, underlying_summary: 2, detail: 3 };
const MEASURE_ORDER = new Map<string, number>([...MEASURES, ...ANNUAL_MEASURES].map((m, i) => [m, i]));

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

type SeriesRow = {
  measure: string;
  unit: string;
  frequency: string;
  seasonal_adjustment: string;
  latest_vintage: Date | string;
  points: { period: string; value: number | string; revisions: number | string; flag?: string | null }[];
};
const toSeries = (r: SeriesRow): ObservedSeries => ({
  measure: r.measure as ObservedSeries["measure"],
  unit: r.unit,
  frequency: r.frequency as ObservedSeries["frequency"],
  seasonalAdjustment: r.seasonal_adjustment,
  latestVintage: iso(r.latest_vintage),
  points: r.points.map((p) => ({ period: iso(p.period), value: Number(p.value), revisions: Number(p.revisions), ...(p.flag ? { flag: p.flag } : {}) }))
});
const byMeasure = (a: { measure: string }, b: { measure: string }) => (MEASURE_ORDER.get(a.measure) ?? 99) - (MEASURE_ORDER.get(b.measure) ?? 99);

export async function datasetInfo(db: Queryable, datasetId: string): Promise<DatasetInfo | null> {
  const { rows } = await db.query(
    `select d.id, d.name, d.refresh_cadence, d.methodology_url, d.stale_after_days,
            s.publisher, s.attribution, s.url, s.redistribution, f.last_success, f.is_stale
     from datasets d join sources s on s.id = d.source_id join dataset_freshness f on f.dataset_id = d.id
     where d.id = $1`,
    [datasetId]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    publisher: r.publisher,
    attribution: r.attribution,
    sourceUrl: r.url,
    methodologyUrl: r.methodology_url,
    refreshCadence: r.refresh_cadence,
    redistribution: r.redistribution,
    lastSuccess: r.last_success ? new Date(r.last_success).toISOString() : null,
    isStale: r.is_stale,
    staleAfterDays: r.stale_after_days
  };
}

/**
 * Observed series for an industry profile, through its NAICS mapping. Values come straight
 * from the stored source records; nothing is estimated or filled in.
 */
export async function getIndustryObserved(db: Queryable, industryId: string): Promise<IndustryObserved> {
  const [mapping, note, dataset, annualDataset, valueAddedDataset] = await Promise.all([
    db.query(
      `select m.naics_code, m.fit, n.title
       from industry_naics m join naics_codes n on n.version = m.naics_version and n.code = m.naics_code
       where m.industry_id = $1 and m.naics_version = $2 order by m.position`,
      [industryId, NAICS_VERSION]
    ),
    db.query(`select note from industry_mapping_notes where industry_id = $1`, [industryId]),
    datasetInfo(db, DATASET_ID),
    datasetInfo(db, ANNUAL_DATASET_ID),
    datasetInfo(db, VALUE_ADDED_DATASET_ID)
  ]);
  const base = { naicsVersion: NAICS_VERSION, mappingNote: note.rows[0]?.note ?? null, dataset, annualDataset, valueAddedDataset };
  if (mapping.rows.length === 0) return { ...base, status: "unmapped", naics: [] };

  const codes = mapping.rows.map((r) => r.naics_code);
  // Latest vintage per period, plus how many earlier vintages exist (revisions).
  const { rows } = await db.query(
    `with picked as (
       select id, naics_code, measure, unit, frequency, ownership, seasonal_adjustment
       from series
       where dataset_id = $1 and naics_version = $2 and naics_code = any($3) and measure = any($4)
     ), latest as (
       select distinct on (o.series_id, o.period_start)
              o.series_id, o.period_start, o.value, o.vintage,
              count(*) over (partition by o.series_id, o.period_start) - 1 as revisions
       from observations o where o.series_id in (select id from picked)
       order by o.series_id, o.period_start, o.vintage desc
     )
     select p.naics_code, p.measure, p.unit, p.frequency, p.ownership, p.seasonal_adjustment,
            max(l.vintage) as latest_vintage,
            json_agg(json_build_object('period', l.period_start, 'value', l.value, 'revisions', l.revisions)
                     order by l.period_start) as points
     from picked p join latest l on l.series_id = p.id
     group by p.id, p.naics_code, p.measure, p.unit, p.frequency, p.ownership, p.seasonal_adjustment`,
    [DATASET_ID, NAICS_VERSION, codes, MEASURES]
  );

  const annual = annualDataset ? await annualBlocks(db, codes) : null;
  const valueAdded = valueAddedDataset ? await valueAddedBlocks(db, codes) : null;

  const naics: NaicsBlock[] = mapping.rows.map((m) => {
    const forCode = rows.filter((r) => r.naics_code === m.naics_code);
    // Show private-sector establishments when BLS publishes them; otherwise the ownership
    // with the most employment (for example local government for public transit).
    const ownership = pickOwnership(forCode);
    const series = forCode.filter((r) => r.ownership === ownership).sort(byMeasure).map(toSeries);
    return {
      code: m.naics_code,
      title: m.title,
      fit: m.fit,
      ownership: series.length ? ownership : null,
      series,
      annual: annual ? (annual.get(m.naics_code) ?? { links: [], series: [] }) : null,
      valueAdded: valueAdded ? (valueAdded.get(m.naics_code) ?? { industry: null, series: null }) : null
    };
  });

  return { ...base, status: naics.some((n) => n.series.length || n.annual?.series.length || n.valueAdded?.series) ? "ok" : "no_data", naics };
}

/**
 * County Business Patterns for each NAICS 2022 code. Census codes recent years in NAICS 2017,
 * so series are matched through the concordance, and only where the two categories cover
 * exactly the same businesses. A partial match is reported as a link with no values.
 */
async function annualBlocks(db: Queryable, codes: string[]): Promise<Map<string, AnnualBlock>> {
  const [links, series] = await Promise.all([
    db.query(
      `select c.from_code as naics_2022, c.to_version, c.to_code, c.relation, n.title
       from naics_concordance c join naics_codes n on n.version = c.to_version and n.code = c.to_code
       where c.from_version = $1 and c.from_code = any($2) and c.to_version <> $1
       order by c.to_version, c.to_code`,
      [NAICS_VERSION, codes]
    ),
    db.query(
      `with picked as (
         select v.series_id as id, v.naics_2022, s.measure, s.unit, s.frequency, s.seasonal_adjustment
         from series_naics_2022 v join series s on s.id = v.series_id
         where s.dataset_id = $1 and v.naics_2022 = any($2) and v.relation = 'equivalent' and s.measure = any($3)
       ), latest as (
         select distinct on (o.series_id, o.period_start)
                o.series_id, o.period_start, o.value, o.vintage, o.status_code,
                count(*) over (partition by o.series_id, o.period_start) - 1 as revisions
         from observations o where o.series_id in (select id from picked)
         order by o.series_id, o.period_start, o.vintage desc
       )
       select p.naics_2022 as naics_code, p.measure, p.unit, p.frequency, p.seasonal_adjustment,
              max(l.vintage) as latest_vintage,
              json_agg(json_build_object('period', l.period_start, 'value', l.value, 'revisions', l.revisions, 'flag', l.status_code)
                       order by l.period_start) as points
       from picked p join latest l on l.series_id = p.id
       group by p.naics_2022, p.measure, p.unit, p.frequency, p.seasonal_adjustment`,
      [ANNUAL_DATASET_ID, codes, ANNUAL_MEASURES]
    )
  ]);
  const out = new Map<string, AnnualBlock>(codes.map((c) => [c, { links: [], series: [] }]));
  for (const r of links.rows) {
    const link: ConcordanceLink = { version: Number(r.to_version), code: r.to_code, title: r.title, relation: r.relation };
    out.get(r.naics_2022)?.links.push(link);
  }
  for (const r of series.rows) out.get(r.naics_code)?.series.push(toSeries(r));
  out.forEach((b) => b.series.sort(byMeasure));
  return out;
}

/**
 * BEA value added for each NAICS 2022 code. BEA uses its own industry codes, so each code is
 * matched to a BEA industry through BEA's industry table: one that covers the same industries
 * if there is one, otherwise the narrowest one that contains the code. A BEA industry that
 * only overlaps the code, or is only part of it, is never used.
 */
async function valueAddedBlocks(db: Queryable, codes: string[]): Promise<Map<string, ValueAddedBlock>> {
  const { rows } = await db.query(
    `with links as (
       select l.naics_code, b.code, b.title, b.level, l.relation
       from bea_naics l join bea_industries b on b.code = l.bea_code
       where l.naics_version = $1 and l.naics_code = any($2) and l.relation in ('equivalent', 'broader')
     ), picked as (
       select s.id, split_part(s.key, ':', 3) as bea_code, s.measure, s.unit, s.frequency, s.seasonal_adjustment
       from series s
       where s.dataset_id = $3 and s.measure = 'value_added' and split_part(s.key, ':', 3) in (select code from links)
     ), latest as (
       select distinct on (o.series_id, o.period_start)
              o.series_id, o.period_start, o.value, o.vintage,
              count(*) over (partition by o.series_id, o.period_start) - 1 as revisions
       from observations o where o.series_id in (select id from picked)
       order by o.series_id, o.period_start, o.vintage desc
     ), agg as (
       select p.bea_code, p.measure, p.unit, p.frequency, p.seasonal_adjustment, max(l.vintage) as latest_vintage,
              json_agg(json_build_object('period', l.period_start, 'value', l.value, 'revisions', l.revisions) order by l.period_start) as points
       from picked p join latest l on l.series_id = p.id
       group by p.bea_code, p.measure, p.unit, p.frequency, p.seasonal_adjustment
     )
     select k.naics_code, k.code as bea_code, k.title as bea_title, k.level as bea_level, k.relation,
            a.measure, a.unit, a.frequency, a.seasonal_adjustment, a.latest_vintage, a.points
     from links k left join agg a on a.bea_code = k.code`,
    [NAICS_VERSION, codes, VALUE_ADDED_DATASET_ID]
  );
  // Best first: an industry with values on file, then an equivalent one, then the narrowest.
  const rank = (r: (typeof rows)[number]) => [r.points ? 0 : 1, r.relation === "equivalent" ? 0 : 1, -(BEA_DEPTH[r.bea_level] ?? 0)];
  const better = (a: (typeof rows)[number], b: (typeof rows)[number]) => {
    const [ra, rb] = [rank(a), rank(b)];
    const i = ra.findIndex((v, n) => v !== rb[n]);
    return i >= 0 && ra[i] < rb[i];
  };
  const out = new Map<string, ValueAddedBlock>();
  for (const code of codes) {
    const best = rows.filter((r) => r.naics_code === code).reduce<(typeof rows)[number] | null>((b, r) => (b === null || better(r, b) ? r : b), null);
    if (!best) continue;
    const industry: BeaIndustry = { code: best.bea_code, title: best.bea_title, level: best.bea_level, relation: best.relation };
    out.set(code, { industry, series: best.points ? toSeries(best) : null });
  }
  return out;
}

function pickOwnership(rows: { ownership: string; measure: string; points: { value: number | string }[] }[]): string | null {
  const employment = rows.filter((r) => r.measure === "employment");
  if (employment.length === 0) return rows[0]?.ownership ?? null;
  if (employment.some((r) => r.ownership === "Private")) return "Private";
  const last = (r: (typeof employment)[number]) => Number(r.points[r.points.length - 1]?.value ?? 0);
  return employment.reduce((best, r) => (last(r) > last(best) ? r : best)).ownership;
}
