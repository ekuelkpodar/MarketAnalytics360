import { DatasetInfo } from "../observedTypes";
import { FuelRow, FuelScenario, fuelShock, InputScenario, MarketRow, MarketScenario, marketShock, propagateCost, ScenarioOptions, ScenarioSource } from "../scenarios";
import { spillover } from "../links";
import { Queryable } from "./db";
import { latestGdp, tradeMatrix } from "./links";
import { datasetInfo } from "./industrySeries";

const FUELS = "27-27_Fuels";
const TOP_INDUSTRIES = 25;

const source = (d: DatasetInfo | null): ScenarioSource[] => (d ? [{ name: d.name, attribution: d.attribution, url: d.sourceUrl, lastSuccess: d.lastSuccess }] : []);
const sources = async (db: Queryable, ids: string[]) => (await Promise.all(ids.map((id) => datasetInfo(db, id)))).flatMap(source);

/** GDP in current dollars for one year, by country, from the World Bank. */
const GDP_JOIN = `
  left join lateral (
    select l.value from series s join latest_observations l on l.series_id = s.id
    where s.dataset_id = 'wb-wdi' and s.measure = 'gdp_usd' and s.country_iso3 = t.reporter_iso3 and l.period_start = make_date(t.year, 1, 1)
  ) g on true`;

export async function getScenarioOptions(db: Queryable): Promise<ScenarioOptions> {
  const [markets, products] = await Promise.all([
    db.query(
      `select c.iso3, c.name from countries c
       where c.iso3 in (select partner_iso3 from trade_partners where flow = 'export' group by 1 having count(*) >= 20) and not c.is_aggregate
       order by c.name`
    ),
    db.query(
      `select c.code, c.title from io_commodities c
       where c.year = (select max(year) from io_commodities) and c.total_intermediate_use > 0
         and exists (select 1 from io_users u where u.year = c.year and u.code = c.code and u.kind = 'industry')
       order by c.title`
    )
  ]);
  return { status: markets.rows.length || products.rows.length ? "ok" : "no_data", markets: markets.rows, products: products.rows };
}

export async function getFuelScenario(db: Queryable, pct: number): Promise<FuelScenario> {
  const { rows } = await db.query(
    `select t.reporter_iso3 as iso3, c.name, t.year, t.exports, t.imports, g.value as gdp
     from (
       select reporter_iso3, year,
              coalesce(sum(value_usd) filter (where flow = 'export'), 0) as exports,
              coalesce(sum(value_usd) filter (where flow = 'import'), 0) as imports
       from trade_products where product_code = $1 group by 1, 2
     ) t
     join countries c on c.iso3 = t.reporter_iso3 and not c.is_aggregate
     ${GDP_JOIN}`,
    [FUELS]
  );
  const data: FuelRow[] = rows.map((r) => ({
    iso3: r.iso3, name: r.name, year: Number(r.year), fuelExports: Number(r.exports), fuelImports: Number(r.imports), gdp: r.gdp == null ? null : Number(r.gdp)
  }));
  return { status: data.length ? "ok" : "no_data", pct, rows: fuelShock(data, pct), sources: await sources(db, ["wits-trade", "wb-wdi"]) };
}

export async function getMarketScenario(db: Queryable, market: string, pct: number): Promise<MarketScenario> {
  const [{ rows }, name, trade, gdp] = await Promise.all([
    db.query(
      `select t.reporter_iso3 as iso3, c.name, t.year, t.value_usd as to_market, w.value_usd as total, g.value as gdp
       from trade_partners t
       join countries c on c.iso3 = t.reporter_iso3 and not c.is_aggregate
       left join trade_partners w on w.reporter_iso3 = t.reporter_iso3 and w.year = t.year and w.flow = 'export' and w.partner_iso3 = 'WLD'
       ${GDP_JOIN}
       where t.flow = 'export' and t.partner_iso3 = $1`,
      [market]
    ),
    db.query(`select iso3, name from countries where iso3 = $1`, [market]),
    tradeMatrix(db),
    latestGdp(db)
  ]);
  const names = new Map([...trade.meta].map(([iso3, m]) => [iso3, m.name]));
  const second = spillover(trade.matrix, market, pct, gdp, names)
    .filter((r) => r.secondPctGdp != null && r.secondUsd > 0)
    .sort((a, b) => b.secondPctGdp! - a.secondPctGdp!)
    .slice(0, 20);
  const data: MarketRow[] = rows.map((r) => ({
    iso3: r.iso3, name: r.name, year: Number(r.year), exportsToMarket: Number(r.to_market), totalExports: r.total == null ? null : Number(r.total), gdp: r.gdp == null ? null : Number(r.gdp)
  }));
  return { status: data.length ? "ok" : "no_data", pct, market: name.rows[0] ?? null, rows: marketShock(data, pct), spillover: data.length ? second : [], sources: await sources(db, ["wits-trade", "wb-wdi"]) };
}

type Matrix = { year: number; shares: Map<string, Map<string, number>>; titles: Map<string, string> };
let cached: { at: number; matrix: Matrix | null } | null = null;

/** Cost of each product per dollar of each industry's output, from BEA's benchmark use table. Kept in memory for an hour. */
async function inputShares(db: Queryable): Promise<Matrix | null> {
  if (cached && Date.now() - cached.at < 3_600_000) return cached.matrix;
  const { rows } = await db.query(
    `select x.year, x.user_code, x.commodity_code, x.value, u.total_output, u.title
     from io_use x join io_users u on u.year = x.year and u.code = x.user_code and u.kind = 'industry'
     where x.year = (select max(year) from io_use) and u.total_output > 0 and x.value > 0
       -- Producers that spend more on inputs than they earn (subsidised public services) cannot pass costs on in prices.
       and coalesce(u.total_intermediate, 0) < u.total_output`
  );
  let matrix: Matrix | null = null;
  if (rows.length) {
    matrix = { year: Number(rows[0].year), shares: new Map(), titles: new Map() };
    for (const r of rows) {
      if (!matrix.shares.has(r.user_code)) matrix.shares.set(r.user_code, new Map());
      matrix.shares.get(r.user_code)!.set(r.commodity_code, Number(r.value) / Number(r.total_output));
      matrix.titles.set(r.user_code, r.title);
    }
  }
  cached = { at: Date.now(), matrix };
  return matrix;
}

export async function getInputScenario(db: Queryable, product: string, pct: number): Promise<InputScenario> {
  const [matrix, title, src] = await Promise.all([
    inputShares(db),
    db.query(`select code, title from io_commodities where code = $1 order by year desc limit 1`, [product]),
    sources(db, ["bea-io-use"])
  ]);
  if (!matrix || !title.rows[0]) return { status: "no_data", pct, year: matrix?.year ?? null, product: null, rows: [], industries: 0, sources: src };
  const effects = propagateCost(matrix.shares, product, pct);
  return {
    status: "ok", pct, year: matrix.year, product: title.rows[0], industries: effects.length,
    rows: effects.slice(0, TOP_INDUSTRIES).map((e) => ({ ...e, title: matrix.titles.get(e.code) ?? e.code })),
    sources: src
  };
}
