import { AnnualBlock, ConcordanceLink, DatasetInfo, IndustryObserved, NaicsBlock, ObservedSeries } from "../observedTypes";
import { Queryable } from "./db";

const DATASET_ID = "bls-qcew";
const NAICS_VERSION = 2022;
const MEASURES = ["employment", "establishments", "avg_weekly_wage"] as const;
const ANNUAL_DATASET_ID = "census-cbp";
const ANNUAL_MEASURES = ["establishments", "employment_mid_march", "annual_payroll"] as const;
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

async function datasetInfo(db: Queryable, datasetId: string): Promise<DatasetInfo | null> {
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
  const [mapping, note, dataset, annualDataset] = await Promise.all([
    db.query(
      `select m.naics_code, m.fit, n.title
       from industry_naics m join naics_codes n on n.version = m.naics_version and n.code = m.naics_code
       where m.industry_id = $1 and m.naics_version = $2 order by m.position`,
      [industryId, NAICS_VERSION]
    ),
    db.query(`select note from industry_mapping_notes where industry_id = $1`, [industryId]),
    datasetInfo(db, DATASET_ID),
    datasetInfo(db, ANNUAL_DATASET_ID)
  ]);
  const base = { naicsVersion: NAICS_VERSION, mappingNote: note.rows[0]?.note ?? null, dataset, annualDataset };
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
      annual: annual ? (annual.get(m.naics_code) ?? { links: [], series: [] }) : null
    };
  });

  return { ...base, status: naics.some((n) => n.series.length || n.annual?.series.length) ? "ok" : "no_data", naics };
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

function pickOwnership(rows: { ownership: string; measure: string; points: { value: number | string }[] }[]): string | null {
  const employment = rows.filter((r) => r.measure === "employment");
  if (employment.length === 0) return rows[0]?.ownership ?? null;
  if (employment.some((r) => r.ownership === "Private")) return "Private";
  const last = (r: (typeof employment)[number]) => Number(r.points[r.points.length - 1]?.value ?? 0);
  return employment.reduce((best, r) => (last(r) > last(best) ? r : best)).ownership;
}
