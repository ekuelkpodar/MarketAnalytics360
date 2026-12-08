import { chooseMatch, IndustryLinkages, LinkageBlock, LinkageParty } from "../linkages";
import { NaicsFit } from "../observedTypes";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

const DATASET_ID = "bea-io-use";
const NAICS_VERSION = 2022;
const TOP = 8;
const num = (v: unknown) => (v == null ? null : Number(v));
const pct = (part: number, whole: number | null) => (whole ? (part / whole) * 100 : null);

/**
 * Suppliers and customers of an industry profile from BEA's benchmark use table. Values are
 * BEA's; the shares are calculated here. A category is shown only through BEA industries that
 * equal it, add up to it, or (with a warning) contain it.
 */
export async function getIndustryLinkages(db: Queryable, industryId: string): Promise<IndustryLinkages> {
  const [mapping, dataset, years] = await Promise.all([
    db.query(
      `select m.naics_code, m.fit, n.title
       from industry_naics m join naics_codes n on n.version = m.naics_version and n.code = m.naics_code
       where m.industry_id = $1 and m.naics_version = $2 order by m.position`,
      [industryId, NAICS_VERSION]
    ),
    datasetInfo(db, DATASET_ID),
    db.query(`select max(year) as year from io_users`)
  ]);
  const year = num(years.rows[0]?.year);
  if (mapping.rows.length === 0) return { status: "unmapped", year, dataset, blocks: [] };
  if (year == null) return { status: "no_data", year: null, dataset, blocks: [] };

  const codes = mapping.rows.map((r) => r.naics_code);
  const links = await db.query(
    `select l.naics_code, l.bea_code as code, l.relation, u.title
     from bea_naics l
     join io_users u on u.year = $1 and u.code = l.bea_code and u.kind = 'industry'
     where l.naics_version = $2 and l.naics_code = any($3)`,
    [year, NAICS_VERSION, codes]
  );

  const blocks: LinkageBlock[] = [];
  for (const m of mapping.rows) {
    const mine = links.rows.filter((l) => l.naics_code === m.naics_code);
    const { match, codes: bea } = chooseMatch(mine);
    const block: LinkageBlock = {
      naicsCode: m.naics_code, naicsTitle: m.title, fit: m.fit as NaicsFit, match,
      beaIndustries: mine.filter((l) => bea.includes(l.code)).map((l) => ({ code: l.code, title: l.title })).sort((a, b) => a.code.localeCompare(b.code)),
      output: null, intermediate: null, valueAdded: null, compensation: null, suppliers: [], customers: [], productUse: null
    };
    if (bea.length) {
      const [totals, suppliers, product, customers] = await Promise.all([
        db.query(
          `select sum(total_output) as output, sum(total_intermediate) as intermediate, sum(value_added) as value_added, sum(compensation) as compensation
           from io_users where year = $1 and code = any($2)`,
          [year, bea]
        ),
        db.query(
          `select c.code, c.title, sum(x.value) as value
           from io_use x join io_commodities c on c.year = x.year and c.code = x.commodity_code
           where x.year = $1 and x.user_code = any($2) group by 1, 2 having sum(x.value) > 0 order by 3 desc limit $3`,
          [year, bea, TOP]
        ),
        db.query(`select sum(total_use) as total_use from io_commodities where year = $1 and code = any($2)`, [year, bea]),
        db.query(
          `select u.code, u.title, u.kind, sum(x.value) as value
           from io_use x join io_users u on u.year = x.year and u.code = x.user_code
           where x.year = $1 and x.commodity_code = any($2) group by 1, 2, 3 having sum(x.value) > 0 order by 4 desc limit $3`,
          [year, bea, TOP]
        )
      ]);
      const t = totals.rows[0] ?? {};
      block.output = num(t.output);
      block.intermediate = num(t.intermediate);
      block.valueAdded = num(t.value_added);
      block.compensation = num(t.compensation);
      block.productUse = num(product.rows[0]?.total_use);
      block.suppliers = suppliers.rows.map((r): LinkageParty => ({ code: r.code, title: r.title, value: Number(r.value), share: pct(Number(r.value), block.intermediate) }));
      block.customers = customers.rows.map((r): LinkageParty => ({ code: r.code, title: r.title, kind: r.kind, value: Number(r.value), share: pct(Number(r.value), block.productUse) }));
    }
    blocks.push(block);
  }
  return { status: "ok", year, dataset, blocks };
}
