import { BankLinks, concentrationOf, concentrationRows, CountryLinks, DependenceRow, GlobalLinks, LinkSource, MatrixRow, PartnerRow, sharesOf, TradeFlow } from "../links";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

const TOP_FLOWS = 40;
const TOP_PARTNERS = 15;
const TOP_DEPENDENTS = 20;

type Loaded = { matrix: MatrixRow[]; meta: Map<string, { name: string; region: string | null; aggregate: boolean }> };
let cached: { at: number; data: Loaded } | null = null;

/**
 * Every reporter's goods trade by partner for the latest year it has declared, with its total
 * (partner WLD). Regional groups are left out as partners. Kept in memory for an hour.
 */
export async function tradeMatrix(db: Queryable): Promise<Loaded> {
  if (cached && Date.now() - cached.at < 3_600_000) return cached.data;
  const [{ rows }, countries] = await Promise.all([
    db.query(
      `select t.reporter_iso3, t.partner_iso3, t.flow, t.value_usd, t.year
       from trade_partners t
       join (select reporter_iso3, max(year) as year from trade_partners group by 1) y on y.reporter_iso3 = t.reporter_iso3 and y.year = t.year
       join countries r on r.iso3 = t.reporter_iso3 and not r.is_aggregate
       join countries p on p.iso3 = t.partner_iso3 and (not p.is_aggregate or p.iso3 = 'WLD')
       where t.value_usd > 0`
    ),
    db.query(`select iso3, name, region, is_aggregate from countries`)
  ]);
  const data: Loaded = {
    matrix: rows.map((r) => ({ reporter: r.reporter_iso3, partner: r.partner_iso3, flow: r.flow as TradeFlow, value: Number(r.value_usd), year: Number(r.year) })),
    meta: new Map(countries.rows.map((c) => [c.iso3, { name: c.name, region: c.region, aggregate: c.is_aggregate }]))
  };
  if (data.matrix.length) cached = { at: Date.now(), data };
  return data;
}

/** GDP in current dollars for the latest year on file, by country. */
export async function latestGdp(db: Queryable): Promise<Map<string, number>> {
  const { rows } = await db.query(
    `select distinct on (s.country_iso3) s.country_iso3, l.value
     from series s join latest_observations l on l.series_id = s.id
     where s.dataset_id = 'wb-wdi' and s.measure = 'gdp_usd' and s.country_iso3 is not null and l.value > 0
     order by s.country_iso3, l.period_start desc`
  );
  return new Map(rows.map((r) => [r.country_iso3, Number(r.value)]));
}

const sources = async (db: Queryable, ids: string[]): Promise<LinkSource[]> =>
  (await Promise.all(ids.map((id) => datasetInfo(db, id)))).flatMap((d) => (d ? [{ name: d.name, attribution: d.attribution, url: d.sourceUrl, lastSuccess: d.lastSuccess }] : []));

export async function getGlobalLinks(db: Queryable): Promise<GlobalLinks> {
  const [{ matrix, meta }, src] = await Promise.all([tradeMatrix(db), sources(db, ["wits-trade"])]);
  const reporters = new Set(matrix.map((r) => r.reporter));
  const named = new Set([...reporters, ...matrix.filter((r) => r.partner !== "WLD").map((r) => r.partner)]);
  const name = (iso3: string) => meta.get(iso3)?.name ?? iso3;
  return {
    status: matrix.length ? "ok" : "no_data",
    countries: [...named].map((iso3) => ({ iso3, name: name(iso3), reports: reporters.has(iso3) })).sort((a, b) => a.name.localeCompare(b.name)),
    flows: matrix
      .filter((r) => r.flow === "export" && r.partner !== "WLD")
      .sort((a, b) => b.value - a.value)
      .slice(0, TOP_FLOWS)
      .map((r) => ({ from: r.reporter, fromName: name(r.reporter), to: r.partner, toName: name(r.partner), value: r.value, year: r.year })),
    concentration: { export: concentrationRows(matrix, "export", meta), import: concentrationRows(matrix, "import", meta) },
    sources: src
  };
}

/** Bank lending to and from one country in the newest quarter on file. Null when the table is empty or the country is in no pair. */
async function bankLinks(db: Queryable, iso3: string, name: (code: string) => string): Promise<BankLinks | null> {
  const { rows } = await db.query(
    `select period_start::text as period, lender_iso3, borrower_iso3, value_usd from bank_claims
     where period_start = (select max(period_start) from bank_claims) and (lender_iso3 = $1 or borrower_iso3 = $1)`,
    [iso3]
  );
  if (!rows.length) return null;
  const owed = rows.filter((r) => r.borrower_iso3 === iso3);
  const lent = rows.filter((r) => r.lender_iso3 === iso3).map((r) => ({ iso3: r.borrower_iso3, name: name(r.borrower_iso3), value: Number(r.value_usd) }));
  const total = owed.find((r) => r.lender_iso3 === "WLD");
  const lentTotal = lent.reduce((s, r) => s + r.value, 0);
  return {
    period: rows[0].period,
    lenders: sharesOf(owed.filter((r) => r.lender_iso3 !== "WLD").map((r) => ({ iso3: r.lender_iso3, name: name(r.lender_iso3), value: Number(r.value_usd) })), total ? Number(total.value_usd) : null, TOP_PARTNERS),
    owedTotal: total ? Number(total.value_usd) : null,
    borrowers: sharesOf(lent, null, TOP_PARTNERS),
    lentTotal: lent.length ? lentTotal : null
  };
}

export async function getCountryLinks(db: Queryable, iso3: string): Promise<CountryLinks> {
  const [{ matrix, meta }, gdp, src] = await Promise.all([tradeMatrix(db), latestGdp(db), sources(db, ["wits-trade", "wb-wdi", "bis-bank-links"])]);
  const country = meta.get(iso3);
  const name = (code: string) => meta.get(code)?.name ?? code;
  const empty = { total: null, partners: [], concentration: concentrationOf([], null) };
  if (!country || country.aggregate) return { status: "no_data", country: null, year: null, exports: empty, imports: empty, sellers: [], buyers: [], banks: null, sources: src };

  const own = matrix.filter((r) => r.reporter === iso3);
  const side = (flow: TradeFlow) => {
    const rows = own.filter((r) => r.flow === flow);
    const total = rows.find((r) => r.partner === "WLD")?.value ?? null;
    const partners = rows.filter((r) => r.partner !== "WLD").sort((a, b) => b.value - a.value);
    const concentration = concentrationOf(partners.map((p) => ({ iso3: p.partner, value: p.value })), total);
    const list: PartnerRow[] = partners.slice(0, TOP_PARTNERS).map((p) => ({ iso3: p.partner, name: name(p.partner), value: p.value, share: total ? (p.value / total) * 100 : null }));
    return { total, partners: list, concentration };
  };

  const totals = new Map(matrix.filter((r) => r.partner === "WLD").map((r) => [`${r.reporter}:${r.flow}`, r.value]));
  const dependents = (flow: TradeFlow): DependenceRow[] =>
    matrix
      .filter((r) => r.partner === iso3 && r.flow === flow && r.reporter !== iso3)
      .map((r) => {
        const total = totals.get(`${r.reporter}:${flow}`);
        const g = gdp.get(r.reporter);
        return { iso3: r.reporter, name: name(r.reporter), year: r.year, value: r.value, shareOfTotal: total ? (r.value / total) * 100 : null, shareOfGdp: g ? (r.value / g) * 100 : null };
      })
      .filter((r) => r.shareOfTotal != null)
      .sort((a, b) => b.shareOfTotal! - a.shareOfTotal!)
      .slice(0, TOP_DEPENDENTS);

  const sellers = dependents("export");
  const buyers = dependents("import");
  const banks = await bankLinks(db, iso3, name);
  return {
    status: own.length || sellers.length || buyers.length || banks ? "ok" : "no_data",
    country: { iso3, name: country.name }, year: own[0]?.year ?? null,
    exports: side("export"), imports: side("import"), sellers, buyers, banks, sources: src
  };
}
