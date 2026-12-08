import { comparableDivision, IndustryInternational, InternationalTable, IsicRef } from "../international";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

const NAICS_VERSION = 2022;

async function table(db: Queryable, datasetId: string, measure: string, kind: InternationalTable["measure"], scope: IsicRef, level: InternationalTable["level"]): Promise<InternationalTable | null> {
  const { rows } = await db.query(
    `select s.country_iso3 as iso3, c.name, s.unit, l.period_start, l.value, l.status_code, t.value as total
     from series s
     join countries c on c.iso3 = s.country_iso3 and not c.is_aggregate
     join lateral (select period_start, value, status_code from latest_observations where series_id = s.id order by period_start desc limit 1) l on true
     left join lateral (
       select lo.value from series ts join latest_observations lo on lo.series_id = ts.id
       where ts.dataset_id = s.dataset_id and ts.country_iso3 = s.country_iso3 and ts.measure = $2 || '_total' and lo.period_start = l.period_start
     ) t on true
     where s.dataset_id = $1 and s.measure = $2 and s.isic_code = $3
     order by l.value desc`,
    [datasetId, measure, scope.code]
  );
  if (rows.length === 0) return null;
  return {
    measure: kind, scope, level, unit: rows[0].unit,
    rows: rows.map((r) => ({
      iso3: r.iso3, name: r.name, year: new Date(r.period_start).getUTCFullYear(), value: Number(r.value),
      share: r.total ? (Number(r.value) / Number(r.total)) * 100 : null, flag: r.status_code
    })),
    dataset: await datasetInfo(db, datasetId)
  };
}

/** The profile's industry in other countries, at the finest international level that still contains all of it. */
export async function getIndustryInternational(db: Queryable, industryId: string): Promise<IndustryInternational> {
  const { rows } = await db.query(
    `select distinct d.code as division, d.title as division_title, sec.code as section, sec.title as section_title
     from industry_naics m
     join naics_codes n on n.version = m.naics_version and n.level = 6 and n.code like m.naics_code || '%'
     join naics_isic l on l.naics_version = n.version and l.naics_code = n.code
     join isic_codes d on d.code = left(l.isic_code, 2)
     join isic_codes sec on sec.code = d.parent_code
     where m.industry_id = $1 and m.naics_version = $2`,
    [industryId, NAICS_VERSION]
  );
  if (rows.length === 0) return { status: "unmapped", divisions: [], sections: [], tables: [] };
  const uniq = (items: IsicRef[]) => [...new Map(items.map((i) => [i.code, i])).values()].sort((a, b) => a.code.localeCompare(b.code));
  const divisions = uniq(rows.map((r) => ({ code: r.division, title: r.division_title })));
  const sections = uniq(rows.map((r) => ({ code: r.section, title: r.section_title })));
  const division = comparableDivision(divisions);
  const section = sections.length === 1 ? sections[0] : null;
  const tables = (
    await Promise.all([
      division ? table(db, "eurostat-industry", "industry_value_added", "value_added", division, "division") : null,
      division ? table(db, "eurostat-industry", "industry_employment", "employment", division, "division") : null,
      section ? table(db, "ilo-employment-industry", "industry_employment", "employment", section, "section") : null
    ])
  ).filter((t): t is InternationalTable => t !== null);
  return { status: tables.length ? "ok" : "no_data", divisions, sections, tables };
}
