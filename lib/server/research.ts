/**
 * Loads the long-history datasets and runs the research engines on them. Results are cached for
 * an hour; every result names the model version and the datasets behind it.
 */
import { getIndustriesList } from "../dataLoader";
import { DatasetInfo } from "../observedTypes";
import { buildPanel, carryForward, combine, diff, lastIndex, monthOf, Panel, pctChange, rollingVol, Values } from "../research/panel";
import { classify, Classification, DEFAULT_OPTIONS, HISTORY, Options, quadrantSeries, RegimeInputs, switchRate, TAXONOMY } from "../research/regimes";
import { transitionTable } from "../research/transitions";
import { realTimeHmm } from "../research/hmm";
import {
  collateralized, DRAGON_REFERENCE, longVolReturns, LONG_VOL_DEFAULTS, LongVolOptions, SLEEVE_DOCS, SleeveSeries, treasuryReturns, TREND_COMMODITIES, TREND_DEFAULTS, trendReturns, TrendOptions
} from "../research/sleeves";
import {
  backtest, BacktestInput, BacktestResult, CostSpec, DEFAULT_COSTS, marginalContributions, PortfolioSpec, returnsByRegime, rollingCorrelation
} from "../research/portfolio";
import {
  combinedReturns, composite, exposures, Exposure, hypotheses, INDUSTRY_MODEL_VERSION, MAPPING, mappingFor, maxDrawdownOf, membership, portfolioKey,
  regimeStats, resilience, RESILIENCE_COMPONENTS, SeriesStats
} from "../research/industry";
import { simulate, SimConfig, SimResult } from "../research/simulate";
import { Queryable } from "./db";
import { datasetInfo } from "./industrySeries";

export const HISTORY_DATASETS = ["fred-history", "ff-industry-49", "ff-factors", "aqr-tsmom", "cboe-vix", "wb-commodities"];
export const FF49 = [
  "Agric", "Food", "Soda", "Beer", "Smoke", "Toys", "Fun", "Books", "Hshld", "Clths", "Hlth", "MedEq", "Drugs", "Chems", "Rubbr", "Txtls", "BldMt",
  "Cnstr", "Steel", "FabPr", "Mach", "ElcEq", "Autos", "Aero", "Ships", "Guns", "Gold", "Mines", "Coal", "Oil", "Util", "Telcm", "PerSv", "BusSv",
  "Hardw", "Softw", "Chips", "LabEq", "Paper", "Boxes", "Trans", "Whlsl", "Rtail", "Meals", "Banks", "Insur", "RlEst", "Fin", "Other"
];
const COMMODITY_KEYS = [...new Set([...TREND_COMMODITIES, "gold"])];

type Loaded = { panel: Panel; latestRetrieved: string | null };
let cache: { at: number; data: Loaded } | null = null;
const TTL = 3_600_000;

export async function loadHistory(db: Queryable): Promise<Loaded> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  const { rows } = await db.query(
    `select s.dataset_id, s.key, o.period_start, o.value, o.vintage
     from series s
     join lateral (
       select distinct on (period_start) period_start, value, vintage from observations
       where series_id = s.id order by period_start, vintage desc
     ) o on true
     where s.dataset_id = any($1::text[]) and (s.dataset_id <> 'wb-commodities' or s.key = any($2::text[]))`,
    [HISTORY_DATASETS.filter((d) => d !== "wb-commodities").concat("wb-commodities"), COMMODITY_KEYS]
  );
  const input: Record<string, { month: string; value: number }[]> = {};
  let latest: string | null = null;
  for (const r of rows) {
    const key = r.dataset_id === "ff-industry-49" ? `ff49:${FF49.find((n) => `ff49_${n.toLowerCase()}` === r.key) ?? r.key}` : r.key;
    (input[key] ??= []).push({ month: monthOf(iso(r.period_start)), value: Number(r.value) });
    const v = iso(r.vintage);
    if (!latest || v > latest) latest = v;
  }
  const data = { panel: buildPanel(input), latestRetrieved: latest };
  if (data.panel.months.length) cache = { at: Date.now(), data };
  return data;
}

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const col = (p: Panel, k: string): Values => p.series[k] ?? p.months.map(() => null);

async function sources(db: Queryable, ids: string[]): Promise<DatasetInfo[]> {
  return (await Promise.all(ids.map((d) => datasetInfo(db, d)))).filter((x): x is DatasetInfo => x !== null);
}

// ------------------------------------------------------------------ U.S. inputs and sleeves

export function usInputs(p: Panel): RegimeInputs & { market: Values } {
  const market = combine(col(p, "mkt_rf"), col(p, "rf"), (a, b) => a + b);
  const ff = col(p, "FEDFUNDS");
  const tb = col(p, "TB3MS");
  const policy = ff.map((x, i) => x ?? tb[i]);
  const cpi = col(p, "CPIAUCNS");
  const realOil = combine(col(p, "WTISPLC"), cpi, (o, c) => o / c);
  return {
    months: p.months, geography: "USA",
    growthYoy: pctChange(col(p, "INDPRO"), 12), growthLabel: "Industrial production",
    inflationYoy: pctChange(cpi, 12), inflationLabel: "Consumer prices",
    policyRate: policy, policyLabel: "Federal funds rate (three-month bill before July 1954)",
    creditSpread: combine(col(p, "BAA"), col(p, "AAA"), (a, b) => a - b),
    volatility: rollingVol(market, 6), volatilityLabel: "Realized volatility of the U.S. market, trailing 6 months",
    equityTotalReturn: market, bondTotalReturn: treasuryReturns(col(p, "GS10")), cpiIndex: cpi,
    realOilYoy: pctChange(realOil, 12), industrialProduction: col(p, "INDPRO"), recession: col(p, "USREC"), market
  };
}

export type SleeveOptions = { trend: "aqr" | "synthetic"; longVol: LongVolOptions; trendOptions: TrendOptions };
export const DEFAULT_SLEEVE_OPTIONS: SleeveOptions = { trend: "aqr", longVol: LONG_VOL_DEFAULTS, trendOptions: TREND_DEFAULTS };

export function buildSleeves(p: Panel, o: SleeveOptions = DEFAULT_SLEEVE_OPTIONS): Record<string, SleeveSeries> {
  const rf = col(p, "rf");
  const market = combine(col(p, "mkt_rf"), rf, (a, b) => a + b);
  const lv = longVolReturns(market, rf, col(p, "vix_month_end"), o.longVol);
  const prices = Object.fromEntries(TREND_COMMODITIES.filter((k) => p.series[k]).map((k) => [k, col(p, k)]));
  const trend = o.trend === "aqr"
    ? { id: "trend", label: "Commodity trend (AQR TSMOM commodities + bills)", returns: collateralized(col(p, "tsmom_commodities"), rf), provenance: "published-research" as const,
        method: "AQR's published 12-month time-series momentum factor for commodity futures (excess return), plus the one-month Treasury bill return as collateral.",
        limitations: ["Gross of management and performance fees.", "AQR's construction, not an investable fund.", "Coverage 1985 to the file's last month (AQR does not update it monthly).", "AQR's licence restricts redistribution: values are used inside calculations only."] }
    : { id: "trend", label: "Commodity trend (synthetic, spot signals)", returns: trendReturns(prices, rf, o.trendOptions).returns, provenance: "synthetic" as const,
        method: `Our ${o.trendOptions.signal} trend model on monthly World Bank spot prices of ${Object.keys(prices).length} commodities, ${o.trendOptions.volTargetPerAsset}% volatility target per asset, ${o.trendOptions.costBps} bps per unit turnover, plus bill collateral.`,
        limitations: ["Spot prices omit futures roll yield and term structure, which drive much of real futures returns.", "Monthly average prices smooth moves.", "Not an investable strategy return."] };
  return {
    equity: { id: "equity", label: "U.S. equities", returns: market, provenance: "observed", method: "Fama-French market excess return plus the one-month Treasury bill.", limitations: ["U.S. only; survivorship of the U.S. market itself is a known bias of U.S.-only history."] },
    treasury: { id: "treasury", label: "10-year Treasury (derived)", returns: treasuryReturns(col(p, "GS10")), provenance: "derived", method: "Par bond at last month's 10-year constant-maturity yield, repriced at this month's yield, plus one month of coupon.", limitations: ["Formula on yields, not a traded index; available from May 1953."] },
    long_vol: { id: "long_vol", label: "Long volatility (synthetic put roll)", returns: lv.returns, provenance: "synthetic", method: `Bills plus one-month puts struck at ${o.longVol.moneyness * 100}% of the index on ${o.longVol.notional}× notional, Black-Scholes priced at VIX × ${o.longVol.skew} skew (from 1990) or ${o.longVol.impliedOverRealized}× trailing realized volatility before, ${o.longVol.spread * 100}% of premium as trading cost.`, limitations: ["Synthetic model, not an observed strategy.", "No intra-month monetization, term structure or manager skill.", "Black-Scholes with a flat skew assumption misprices tails.", "Spot VIX is used only as the implied-volatility input, never as a return."] },
    trend,
    gold: { id: "gold", label: "Gold (derived)", returns: pctChange(col(p, "gold"), 1), provenance: "derived", method: "Month-on-month change in the World Bank monthly average gold price.", limitations: ["Monthly averages smooth volatility.", "Price fixed near $35 until 1971.", "No storage or insurance cost."] },
    cash: { id: "cash", label: "Treasury bills", returns: rf, provenance: "observed", method: "Fama-French one-month Treasury bill return.", limitations: [] }
  };
}

// ------------------------------------------------------------------ regimes

let usCache: { key: string; at: number; data: Classification } | null = null;

export function usClassification(p: Panel, o: Options = DEFAULT_OPTIONS): Classification {
  const key = JSON.stringify(o) + p.months.length;
  if (usCache && usCache.key === key && Date.now() - usCache.at < TTL) return usCache.data;
  const data = classify(usInputs(p), o);
  if (o === DEFAULT_OPTIONS || JSON.stringify(o) === JSON.stringify(DEFAULT_OPTIONS)) usCache = { key, at: Date.now(), data };
  return data;
}

export type UsRegimeReport = {
  status: "ok" | "not_connected" | "no_data" | "error";
  model: string;
  taxonomyVersion: string;
  options: Options;
  latest: Classification["latest"];
  history: Classification["history"];
  transitions: ReturnType<typeof transitionTable> | null;
  stability: { switchRate: number; sensitivity: { band: number; switchRate: number; latest: string }[] };
  hmm: { model: string; note: string; latest: number | null; latestMonth: string | null; agreement: number | null; turbulent: (number | null)[] } | null;
  eras: typeof HISTORY.eras;
  events: typeof HISTORY.events;
  periods: PeriodPerformance[];
  datasets: DatasetInfo[];
};

export type PeriodPerformance = {
  id: string; kind: "era" | "event"; start: string; end: string; months: number;
  assets: { sleeve: string; label: string; provenance: string; nominal: number | null; real: number | null; months: number }[];
  bestIndustries: { portfolio: string; relative: number }[];
  worstIndustries: { portfolio: string; relative: number }[];
  note: string;
};

function compound(v: Values, from: number, to: number): { r: number | null; n: number } {
  let g = 1;
  let n = 0;
  for (let i = from; i <= to; i++) {
    const x = v[i];
    if (x === null) continue;
    g *= 1 + x / 100;
    n++;
  }
  return n >= Math.max(3, (to - from + 1) * 0.9) ? { r: (Math.pow(g, 12 / n) - 1) * 100, n } : { r: null, n };
}

/** Annualized asset-class and industry returns over each historical era and event (U.S. data). */
export function periodPerformance(p: Panel): PeriodPerformance[] {
  const sl = buildSleeves(p);
  const cpi = col(p, "CPIAUCNS");
  const market = sl.equity.returns;
  const periods = [
    ...HISTORY.eras.map((e) => ({ id: e.id, kind: "era" as const, start: e.start, end: e.end })),
    ...HISTORY.events.filter((e) => e.geography.includes("USA") || e.geography.includes("World")).map((e) => ({ id: e.id, kind: "event" as const, start: e.start, end: e.end }))
  ];
  const last = p.months[p.months.length - 1];
  return periods.flatMap((per) => {
    const from = Math.max(p.months.indexOf(per.start), 0);
    const end = per.end ?? last;
    const to = p.months.indexOf(end) >= 0 ? p.months.indexOf(end) : p.months.length - 1;
    if (per.start < p.months[0] || to <= from) return [];
    const inflation = cpi[from - 1] != null && cpi[to] != null ? (Math.pow((cpi[to] as number) / (cpi[from - 1] as number), 12 / (to - from + 1)) - 1) * 100 : null;
    const assets = ["equity", "treasury", "gold", "trend", "long_vol", "cash"].map((k) => {
      const c = compound(sl[k].returns, from, to);
      return { sleeve: k, label: sl[k].label, provenance: sl[k].provenance, nominal: c.r, real: c.r !== null && inflation !== null ? ((1 + c.r / 100) / (1 + inflation / 100) - 1) * 100 : null, months: c.n };
    });
    const rel = FF49.map((n) => {
      const v = col(p, `ff49:${n}`);
      const a = compound(v, from, to);
      const m = compound(market, from, to);
      return { portfolio: n, relative: a.r !== null && m.r !== null ? a.r - m.r : null };
    }).filter((x): x is { portfolio: string; relative: number } => x.relative !== null).sort((a, b) => b.relative - a.relative);
    return [{
      id: per.id, kind: per.kind, start: per.start, end, months: to - from + 1, assets,
      bestIndustries: rel.slice(0, 3), worstIndustries: rel.slice(-3).reverse(),
      note: "Annualized U.S. returns over the period. Industry figures are Fama-French portfolios relative to the market. Long volatility is synthetic; trend before 1985 is not available in the default (AQR) series. A period needs data for at least 90% of its months."
    }];
  });
}

export async function getUsRegimes(db: Queryable, o: Options = DEFAULT_OPTIONS): Promise<UsRegimeReport> {
  const { panel } = await loadHistory(db);
  const base = { model: "", taxonomyVersion: TAXONOMY.version, options: o, latest: null, history: [], transitions: null, stability: { switchRate: NaN, sensitivity: [] }, hmm: null, eras: HISTORY.eras, events: HISTORY.events, periods: [], datasets: [] };
  if (!panel.months.length) return { ...base, status: "no_data" };
  const c = usClassification(panel, o);
  const inputs = usInputs(panel);
  const quad = c.history.map((h) => h.quadrant);
  const sensitivity = [0, 0.25, 0.5, 1].map((band) => {
    const q = quadrantSeries(inputs, { ...o, band }).map((x) => x.regime);
    return { band, switchRate: switchRate(q), latest: [...q].reverse().find((x) => x !== "unknown") ?? "unknown" };
  });
  const hmm = realTimeHmm(panel.months, col(panel, "mkt_rf"));
  const pairs = c.history.map((h, i) => [h.volatility, hmm.turbulent[i]] as const).filter(([v, t]) => t !== null && v !== "unknown");
  const agreement = pairs.length ? pairs.filter(([v, t]) => (v === "volatility_expansion") === ((t as number) > 0.5)).length / pairs.length : null;
  const li = lastIndex(hmm.turbulent);
  return {
    ...base, status: "ok", model: c.model, latest: c.latest, history: c.history.filter((h) => h.month >= "1920-01"),
    transitions: transitionTable(panel.months, quad, ["goldilocks", "reflation", "stagflation", "disinflationary_slowdown"]),
    stability: { switchRate: switchRate(quad), sensitivity },
    periods: periodPerformance(panel),
    hmm: { model: hmm.model, note: hmm.note, latest: li >= 0 ? hmm.turbulent[li] : null, latestMonth: li >= 0 ? panel.months[li] : null, agreement, turbulent: hmm.turbulent.slice(panel.months.indexOf("1920-01")) },
    datasets: await sources(db, ["fred-history", "ff-factors", "cboe-vix"])
  };
}

// ------------------------------------------------------------------ countries

export type CountryRegime = {
  iso3: string; name: string; region: string | null; incomeGroup: string | null;
  month: string | null; quadrant: string; quadrantConfidence: string; monetary: string; credit: string; volatility: string; stress: number | null;
  growthIndicator: string | null; growthMomentum: number | null; inflationMomentum: number | null; inflation: number | null; policyRate: number | null;
  latestInputMonth: string | null; stale: boolean; missing: string[]; history: { month: string; quadrant: string }[];
};

export async function getCountryRegimes(db: Queryable, o: Options = DEFAULT_OPTIONS): Promise<{ status: "ok" | "no_data"; model: string; asOf: string; countries: CountryRegime[]; datasets: DatasetInfo[] }> {
  const { rows } = await db.query(
    `select s.dataset_id, s.measure, s.country_iso3, s.frequency, o.period_start, o.value
     from series s
     join lateral (select distinct on (period_start) period_start, value from observations where series_id = s.id order by period_start, vintage desc) o on true
     where s.country_iso3 is not null and (s.dataset_id, s.measure) in
       (('bis-cpi','cpi_inflation'),('oecd-industrial-production','industrial_production'),('oecd-cli','leading_indicator'),('bis-policy-rates','policy_rate'),
        ('bis-credit','private_credit_gdp'),('ecb-ciss','financial_stress'),('oecd-share-prices','share_prices'))`
  );
  const { rows: cs } = await db.query(`select iso3, name, region, income_group from countries where not is_aggregate or iso3 = 'EMU'`);
  const by = new Map<string, Record<string, { month: string; value: number }[]>>();
  for (const r of rows) {
    const c = by.get(r.country_iso3) ?? {};
    (c[r.measure] ??= []).push({ month: monthOf(iso(r.period_start)), value: Number(r.value) });
    by.set(r.country_iso3, c);
  }
  const today = new Date().toISOString().slice(0, 7);
  const out: CountryRegime[] = [];
  for (const meta of cs) {
    const d = by.get(meta.iso3);
    if (!d || !d.cpi_inflation) continue;
    // Euro-area members have no national policy rate: the ECB's applies.
    if (!d.policy_rate && EURO_MEMBERS.has(meta.iso3) && by.get("EMU")?.policy_rate) d.policy_rate = by.get("EMU")!.policy_rate;
    const panel = buildPanel(d);
    const hasIp = !!d.industrial_production;
    const growth = hasIp ? pctChange(col(panel, "industrial_production"), 12) : d.leading_indicator ? diff(col(panel, "leading_indicator"), 12) : null;
    const missing: string[] = [];
    if (!growth) missing.push("industrial production or leading indicator");
    if (!d.policy_rate) missing.push("policy rate");
    if (!d.private_credit_gdp) missing.push("credit");
    if (!d.share_prices) missing.push("share prices");
    const share = col(panel, "share_prices");
    const inputs: RegimeInputs = {
      months: panel.months, geography: meta.iso3,
      growthYoy: growth ?? panel.months.map(() => null), growthLabel: hasIp ? "Industrial production" : "Leading indicator (change over a year, points)",
      inflationYoy: col(panel, "cpi_inflation"), inflationLabel: "Consumer prices",
      policyRate: col(panel, "policy_rate"), policyLabel: "Central bank policy rate",
      creditGdpChange: d.private_credit_gdp ? carryForward(diff(carryForward(col(panel, "private_credit_gdp"), 2), 12), 0) : undefined,
      volatility: d.share_prices ? rollingVol(pctChange(share, 1), 6) : panel.months.map(() => null), volatilityLabel: "Realized volatility of the share price index, trailing 6 months",
      stress: d.financial_stress ? col(panel, "financial_stress") : undefined
    };
    const c = classify(inputs, o);
    const L = c.latest;
    const q = L?.calls[0];
    const qi = q?.month ? panel.months.indexOf(q.month) : -1;
    const inMonth = q?.inputs.find((x) => x.month)?.month ?? null;
    const latestInputMonth = [growth, col(panel, "cpi_inflation")].map((v) => (v ? panel.months[lastIndex(v)] : null)).filter(Boolean).sort()[0] ?? null;
    out.push({
      iso3: meta.iso3, name: meta.name, region: meta.region, incomeGroup: meta.income_group,
      month: q?.month ?? L?.month ?? null, quadrant: q?.regime ?? "unknown", quadrantConfidence: q?.confidence ?? "insufficient",
      monetary: L?.calls[1].regime ?? "unknown", credit: L?.calls[2].regime ?? "unknown", volatility: L?.calls[3].regime ?? "unknown",
      stress: d.financial_stress ? col(panel, "financial_stress")[lastIndex(col(panel, "financial_stress"))] : null,
      growthIndicator: growth ? inputs.growthLabel : null,
      growthMomentum: q?.inputs[0].value ?? null, inflationMomentum: q?.inputs[1].value ?? null,
      inflation: qi >= 0 ? inputs.inflationYoy[qi] : null, policyRate: qi >= 0 ? inputs.policyRate[qi] : null,
      latestInputMonth: latestInputMonth ?? inMonth, stale: !latestInputMonth || monthsBetween(latestInputMonth, today) > 6, missing,
      history: c.history.filter((h) => h.month >= "2005-01").map((h) => ({ month: h.month, quadrant: h.quadrant }))
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return { status: out.length ? "ok" : "no_data", model: DEFAULT_OPTIONS === o ? "regime-rules-1.0" : "regime-rules-1.0 (custom options)", asOf: today, countries: out, datasets: await sources(db, ["bis-cpi", "oecd-industrial-production", "oecd-cli", "bis-policy-rates", "bis-credit", "oecd-share-prices", "ecb-ciss"]) };
}

const EURO_MEMBERS = new Set(["AUT", "BEL", "CYP", "EST", "FIN", "FRA", "DEU", "GRC", "IRL", "ITA", "LVA", "LTU", "LUX", "MLT", "NLD", "PRT", "SVK", "SVN", "ESP", "HRV"]);
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

// ------------------------------------------------------------------ industries

export type IndustryRow = {
  industryId: string; name: string; category: string; fit: string; confidence: string; portfolios: string[]; overlapGroup: string | null; rationale: string;
  key: string | null; firstMonth: string | null;
  cells: SeriesStats["cells"]; exposure: Exposure | null; resilience: { scores: Record<string, number | null>; raw: Record<string, number | null> } | null;
  hypotheses: ReturnType<typeof hypotheses>;
};

export type IndustryResearch = {
  status: "ok" | "no_data";
  model: string; taxonomyVersion: string; regimes: { id: string; name: string; family: string; detection: string }[];
  rows: IndustryRow[]; portfolios: { key: string; firstMonth: string | null; cells: SeriesStats["cells"]; exposure: Exposure | null }[];
  resilienceComponents: typeof RESILIENCE_COMPONENTS; defaultWeights: Record<string, number>;
  method: string[]; datasets: DatasetInfo[];
};

let industryCache: { at: number; data: IndustryResearch } | null = null;

export async function getIndustryResearch(db: Queryable, industries: { id: string; name: string; category: string }[]): Promise<IndustryResearch> {
  if (industryCache && Date.now() - industryCache.at < TTL) return industryCache.data;
  const { panel } = await loadHistory(db);
  const regimes = TAXONOMY.regimes.filter((r) => r.detection !== "not-modeled");
  const base = {
    model: INDUSTRY_MODEL_VERSION, taxonomyVersion: MAPPING.taxonomyVersion, regimes: TAXONOMY.regimes.map((r) => ({ id: r.id, name: r.name, family: r.family, detection: r.detection })),
    resilienceComponents: RESILIENCE_COMPONENTS, defaultWeights: { inflation: 1, rates: 1, credit: 1, recession: 1, drawdown: 1, diversification: 1 },
    method: [
      "Returns: Fama-French value-weighted U.S. industry portfolios (SIC-based), mapped to each industry; several portfolios are combined with equal weights.",
      "Relative return = industry return minus the U.S. market return in the same month, averaged over the months of each regime and annualized (× 12).",
      "Regime months come from the rule-based U.S. classification (retrospective: inputs as now published, no publication delay) plus dated historical events.",
      "95% intervals use Newey-West standard errors with 6 lags, because regime months come in runs.",
      `Signals are tested together: a cell is called positive or negative only if it survives the Benjamini-Hochberg false-discovery-rate control at ${10}% across every tested cell; 'strong' adds a size of at least 5 points a year.`,
      "Cells with fewer than 24 months or fewer than 2 separate episodes are 'insufficient evidence', shown in gray, not as zero.",
      "Investment returns only. Economic (output, employment) and corporate fundamental (margins, cash flow) measures are not available as long histories in this release.",
      "Associations, not causes."
    ]
  };
  if (!panel.months.length) return { ...base, status: "no_data", rows: [], portfolios: [], datasets: [] };
  const us = usClassification(panel);
  const member = membership(us.history);
  const inputs = usInputs(panel);
  const ffReturns = Object.fromEntries(FF49.map((n) => [n, col(panel, `ff49:${n}`)]));
  const unique = new Map<string, Values>();
  for (const n of FF49) unique.set(n, ffReturns[n]);
  for (const m of MAPPING.mappings) if (m.portfolios.length > 1) unique.set(portfolioKey(m.portfolios), combinedReturns(m.portfolios, ffReturns)!);
  const series = Object.fromEntries(unique);
  const inflationMonthly = pctChange(col(panel, "CPIAUCNS"), 1);
  const stats = regimeStats(series, panel.months, inputs.market, inflationMonthly, member, regimes.map((r) => r.id));
  const expo = exposures(series, { months: panel.months, mktExcess: col(panel, "mkt_rf"), rf: col(panel, "rf"), cpi: col(panel, "CPIAUCNS"), gs10: col(panel, "GS10"), baa: col(panel, "BAA"), aaa: col(panel, "AAA"), oil: col(panel, "WTISPLC"), ip: col(panel, "INDPRO") });
  const dd = Object.fromEntries(Object.entries(series).map(([k, v]) => [k, maxDrawdownOf(v) ?? NaN]));
  const res = resilience(stats, expo, dd);
  const byKey = (k: string | null) => (k ? stats.find((s) => s.key === k) ?? null : null);
  const rows: IndustryRow[] = industries.map((ind) => {
    const m = mappingFor(ind.id);
    const key = m && m.portfolios.length ? portfolioKey(m.portfolios) : null;
    const s = byKey(key);
    return {
      industryId: ind.id, name: ind.name, category: ind.category, fit: m?.fit ?? "unavailable", confidence: m?.confidence ?? "none", portfolios: m?.portfolios ?? [],
      overlapGroup: m?.overlapGroup ?? null, rationale: m?.rationale ?? "Not mapped.", key, firstMonth: s?.firstMonth ?? null,
      cells: s?.cells ?? regimes.map((r) => ({ regime: r.id, months: 0, episodes: 0, period: null, relativeMean: null, relativeMedian: null, relativeSd: null, ciLow: null, ciHigh: null, p: null, discovery: false, absoluteMean: null, realMean: null, marketMean: null, classification: "insufficient" as const })),
      exposure: expo.find((e) => e.key === key) ?? null, resilience: res.find((r) => r.key === key) ?? null, hypotheses: hypotheses(m?.tags ?? [])
    };
  });
  const data: IndustryResearch = {
    ...base, status: "ok", rows,
    portfolios: FF49.map((n) => ({ key: n, firstMonth: byKey(n)?.firstMonth ?? null, cells: byKey(n)?.cells ?? [], exposure: expo.find((e) => e.key === n) ?? null })),
    datasets: await sources(db, ["ff-industry-49", "ff-factors", "fred-history"])
  };
  industryCache = { at: Date.now(), data };
  return data;
}

export { composite };

export function matrixToCsv(r: IndustryResearch, metric: "relativeMean" | "absoluteMean" | "realMean" | "classification"): string {
  const regs = r.regimes.filter((x) => x.detection !== "not-modeled");
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ["industry_id", "industry", "mapping_fit", "portfolios", ...regs.flatMap((g) => [`${g.id}_${metric}`, `${g.id}_months`, `${g.id}_class`])];
  const lines = r.rows.map((row) => [row.industryId, row.name, row.fit, row.portfolios.join("+"), ...regs.flatMap((g) => {
    const c = row.cells.find((x) => x.regime === g.id);
    const v = c ? (metric === "classification" ? c.classification : c[metric]) : null;
    return [v === null || v === undefined ? "" : typeof v === "number" ? v.toFixed(3) : v, String(c?.months ?? 0), c?.classification ?? "insufficient"];
  })].map((x) => esc(String(x))).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}

// ------------------------------------------------------------------ portfolios

export function referenceSpecs(): PortfolioSpec[] {
  const dragonW = DRAGON_REFERENCE.weights;
  return [
    { id: "dragon", label: "Dragon-inspired (reference weights, cash-funded)", kind: "reconstruction", rule: "fixed", weights: dragonW, rebalance: "monthly", leverage: 1 },
    { id: "dragon_vt", label: "Dragon-inspired, 10% volatility target", kind: "reconstruction", rule: "fixed", weights: dragonW, rebalance: "monthly", leverage: 1, volTarget: 10, maxLeverage: 2 },
    { id: "equity", label: "100% U.S. equities", kind: "benchmark", rule: "fixed", weights: { equity: 100 }, rebalance: "monthly", leverage: 1 },
    { id: "sixty_forty", label: "60/40 equities/Treasuries", kind: "benchmark", rule: "fixed", weights: { equity: 60, treasury: 40 }, rebalance: "monthly", leverage: 1 },
    { id: "permanent", label: "Permanent Portfolio (25% each)", kind: "benchmark", rule: "fixed", weights: { equity: 25, treasury: 25, cash: 25, gold: 25 }, rebalance: "annual", leverage: 1 },
    { id: "equal", label: "Equal weight, five sleeves", kind: "benchmark", rule: "equal", weights: { equity: 1, treasury: 1, long_vol: 1, trend: 1, gold: 1 }, rebalance: "monthly", leverage: 1 },
    { id: "risk_parity", label: "Risk parity (inverse volatility, 60-month lookback)", kind: "benchmark", rule: "inverse_vol", weights: { equity: 1, treasury: 1, long_vol: 1, trend: 1, gold: 1 }, rebalance: "monthly", leverage: 1 },
    { id: "min_variance", label: "Minimum variance (long-only, 60-month lookback)", kind: "benchmark", rule: "min_variance", weights: { equity: 1, treasury: 1, long_vol: 1, trend: 1, gold: 1 }, rebalance: "quarterly", leverage: 1 },
    { id: "max_div", label: "Maximum diversification (long-only, 60-month lookback)", kind: "benchmark", rule: "max_diversification", weights: { equity: 1, treasury: 1, long_vol: 1, trend: 1, gold: 1 }, rebalance: "quarterly", leverage: 1 },
    {
      id: "regime_tilt", label: "Experimental: regime tilts on Dragon weights", kind: "experimental", rule: "regime_tilt", weights: dragonW, rebalance: "monthly", leverage: 1,
      tilts: {
        goldilocks: { equity: 8, long_vol: -4, gold: -4 },
        reflation: { trend: 5, treasury: -5 },
        stagflation: { equity: -8, trend: 4, gold: 4 },
        disinflationary_slowdown: { treasury: 5, long_vol: 3, equity: -8 }
      }
    }
  ];
}

export type PortfolioRun = {
  status: "ok" | "no_data" | "invalid";
  error?: string;
  reference: typeof DRAGON_REFERENCE;
  sleeves: { id: string; label: string; provenance: string; method: string; limitations: string[]; first: string | null; last: string | null; doc: (typeof SLEEVE_DOCS)[string] | null }[];
  window: { start: string; end: string } | null;
  results: (Omit<BacktestResult, "weights"> & { lastWeights: Record<string, number> })[];
  marginal: ReturnType<typeof marginalContributions>;
  byRegime: ReturnType<typeof returnsByRegime>;
  correlations: { months: string[]; equityTreasury: Values; equityLongVol: Values; equityTrend: Values; equityGold: Values };
  costs: CostSpec;
  warnings: string[];
  datasets: DatasetInfo[];
};

const firstLast = (v: Values, months: string[]) => {
  const f = v.findIndex((x) => x !== null);
  const l = lastIndex(v);
  return { first: f >= 0 ? months[f] : null, last: l >= 0 ? months[l] : null };
};

export async function runPortfolios(
  db: Queryable, specs: PortfolioSpec[], costs: CostSpec = DEFAULT_COSTS, sleeveOptions: SleeveOptions = DEFAULT_SLEEVE_OPTIONS, range?: { start?: string; end?: string }
): Promise<PortfolioRun> {
  const { panel } = await loadHistory(db);
  const reference = DRAGON_REFERENCE;
  if (!panel.months.length) return { status: "no_data", reference, sleeves: [], window: null, results: [], marginal: [], byRegime: [], correlations: { months: [], equityTreasury: [], equityLongVol: [], equityTrend: [], equityGold: [] }, costs, warnings: [], datasets: [] };
  const sl = buildSleeves(panel, sleeveOptions);
  const realTime = classify(usInputs(panel), { ...DEFAULT_OPTIONS, publicationLag: 1 });
  const input: BacktestInput = {
    months: panel.months, sleeves: Object.fromEntries(Object.entries(sl).map(([k, s]) => [k, s.returns])), rf: col(panel, "rf"), cpi: col(panel, "CPIAUCNS"),
    // tilts act on the regime known at the start of the month: last month's call with a one-month publication delay
    regimes: realTime.history.map((_, i) => (i ? realTime.history[i - 1].quadrant : "unknown"))
  };
  // common window: every sleeve used by any spec
  const used = [...new Set(specs.flatMap((s) => Object.keys(s.weights)))];
  const ok = panel.months.map((_, i) => input.rf[i] !== null && used.every((s) => input.sleeves[s]?.[i] != null));
  let from = ok.indexOf(true);
  let to = from;
  while (to + 1 < ok.length && ok[to + 1]) to++;
  if (range?.start) from = Math.max(from, panel.months.indexOf(range.start) >= 0 ? panel.months.indexOf(range.start) : from);
  if (range?.end && panel.months.indexOf(range.end) >= 0) to = Math.min(to, panel.months.indexOf(range.end));
  if (from < 0 || to - from < 72) return { status: "invalid", error: "Fewer than six years in which every chosen sleeve has data.", reference, sleeves: [], window: null, results: [], marginal: [], byRegime: [], correlations: { months: [], equityTreasury: [], equityLongVol: [], equityTrend: [], equityGold: [] }, costs, warnings: [], datasets: [] };
  // dynamic rules start after their lookback, so start everything there for a fair comparison
  const dynamic = specs.some((s) => !["fixed", "equal", "regime_tilt"].includes(s.rule));
  const start = dynamic ? from + 60 : from;
  const results = specs.map((s) => backtest(s, input, costs, [dynamic && ["fixed", "equal", "regime_tilt"].includes(s.rule) ? start : from, to])).filter((r): r is BacktestResult => r !== null);
  const dragon = results.find((r) => r.spec.id === "dragon" || r.spec.kind === "user") ?? results[0];
  const window: [number, number] = [start, to];
  const corrN = 36;
  const warnings = [
    "Past simulated results; not investment advice and not a forecast.",
    "Every portfolio is shown over the same months with the same costs. Leveraged and volatility-targeted portfolios show their average leverage beside their results.",
    ...Object.values(sl).filter((s) => used.includes(s.id) && s.provenance === "synthetic").map((s) => `${s.label} is a synthetic model, not an observed return.`),
    "Regime tilts use last month's growth-inflation call with a one-month publication delay; the tilt sizes were set by hand before testing and were not fitted.",
    "Data are the values as now published; historical revisions are not replayed for these sources, so the evidence status is 'retrospective simulation', not point-in-time."
  ];
  return {
    status: "ok", reference,
    sleeves: Object.values(sl).map((s) => ({ id: s.id, label: s.label, provenance: s.provenance, method: s.method, limitations: s.limitations, ...firstLast(s.returns, panel.months), doc: SLEEVE_DOCS[s.id] ?? null })),
    window: { start: panel.months[start], end: panel.months[to] },
    results: results.map(({ weights, ...r }) => ({ ...r, lastWeights: weights[weights.length - 1] })),
    marginal: dragon && dragon.spec.rule !== "inverse_vol" ? marginalContributions(dragon.spec, input, costs, dragon) : [],
    byRegime: returnsByRegime(realTime.history.map((h) => h.quadrant), Object.fromEntries(Object.entries(input.sleeves).filter(([k]) => used.includes(k))), window),
    correlations: {
      months: panel.months.slice(start, to + 1),
      equityTreasury: rollingCorrelation(input.sleeves.equity, input.sleeves.treasury, corrN).slice(start, to + 1),
      equityLongVol: rollingCorrelation(input.sleeves.equity, input.sleeves.long_vol, corrN).slice(start, to + 1),
      equityTrend: rollingCorrelation(input.sleeves.equity, input.sleeves.trend, corrN).slice(start, to + 1),
      equityGold: rollingCorrelation(input.sleeves.equity, input.sleeves.gold, corrN).slice(start, to + 1)
    },
    costs, warnings, datasets: await sources(db, ["ff-factors", "fred-history", "aqr-tsmom", "cboe-vix", "wb-commodities"])
  };
}

export async function runSimulation(db: Queryable, cfg: SimConfig, sleeveOptions: SleeveOptions = DEFAULT_SLEEVE_OPTIONS): Promise<SimResult | { error: string }> {
  const { panel } = await loadHistory(db);
  const sl = buildSleeves(panel, sleeveOptions);
  const infl = pctChange(col(panel, "CPIAUCNS"), 1);
  const rf = col(panel, "rf");
  const quad = usClassification(panel).history.map((h) => h.quadrant);
  const used = Object.keys(cfg.weights).filter((k) => cfg.weights[k] > 0);
  for (const s of used) if (!sl[s]) return { error: `Unknown sleeve ${s}` };
  const rows = panel.months.flatMap((_, i) =>
    infl[i] !== null && rf[i] !== null && used.every((s) => sl[s].returns[i] !== null)
      ? [{ sleeves: Object.fromEntries(used.map((s) => [s, sl[s].returns[i] as number])), inflation: infl[i] as number, bill: rf[i] as number, regime: quad[i] }]
      : []
  );
  try {
    return simulate({ rows }, cfg);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Test hook: drop cached data. */
export function clearResearchCache() {
  cache = null;
  usCache = null;
  industryCache = null;
}

export function industryList() {
  return getIndustriesList().map((i) => ({ id: i.id, name: i.name, category: i.category }));
}
