import { CountrySeries, WorldPoint } from "./world";

// Readings worked out from one country's own series: rule-of-thumb pressure checks, years in
// its past that looked like now, a comparison of publishers' projections, and a current-quarter
// growth estimate that is shown only when it has beaten simple baselines in the past.

const actual = (points: WorldPoint[]) => points.filter((p) => !p.forecast);
const last = (s: CountrySeries | undefined) => (s ? actual(s.points).slice(-1)[0] : undefined);
const find = (series: CountrySeries[], id: string) => series.find((s) => s.indicator.id === id);

// ---------- pressure points ----------

export interface PressureCheck {
  id: string;
  label: string;
  /** The rule in words, for example "below 3 months of imports". */
  rule: string;
  indicator: string;
  value: number | null;
  period: string | null;
  frequency: string | null;
  /** Null when the figure is not on file, so the check could not be made. */
  triggered: boolean | null;
  /** Why the check was not made although a figure is on file. */
  skipped?: string;
}

export const PRESSURE_NOTE =
  "These are common rules of thumb applied mechanically to the latest published figures. They are not a rating or a prediction: " +
  "a country can cross several lines for years without a crisis, and can get into trouble without crossing any. A check with no figure on file is not counted either way. The two reserves checks are meant for economies that borrow in foreign currency and are not applied to high-income ones. A figure more than three years old is shown but not judged.";

const RULES: { id: string; label: string; indicator: string; fallback?: string; rule: string; test: (v: number) => boolean }[] = [
  { id: "reserves", label: "Thin foreign exchange reserves", indicator: "reserves_months", rule: "reserves cover less than 3 months of imports", test: (v) => v < 3 },
  { id: "short_debt", label: "Short-term foreign debt exceeds reserves", indicator: "short_term_debt_reserves", rule: "external debt due within a year is more than 100% of reserves", test: (v) => v > 100 },
  { id: "current_account", label: "Large current account deficit", indicator: "current_account_gdp", rule: "deficit larger than 5% of GDP", test: (v) => v < -5 },
  // Monthly figures where the BIS publishes them, otherwise the World Bank's annual rate.
  { id: "inflation", label: "High inflation", indicator: "cpi_inflation", fallback: "inflation", rule: "consumer prices rising faster than 10% a year", test: (v) => v > 10 },
  { id: "fiscal", label: "Large budget deficit", indicator: "weo_fiscal_balance_gdp", rule: "general government deficit larger than 5% of GDP", test: (v) => v < -5 },
  { id: "public_debt", label: "High public debt", indicator: "weo_gov_debt_gdp", rule: "general government debt above 90% of GDP", test: (v) => v > 90 },
  { id: "debt_service", label: "Heavy private debt service", indicator: "debt_service_ratio", rule: "households and companies spend more than 20% of income on debt service", test: (v) => v > 20 }
];

/** The reserves rules were written for economies that borrow in other countries' currencies; they say little about high-income ones. */
const RESERVE_RULES = new Set(["reserves", "short_debt"]);
/** A figure for a year more than this many years back is too old to judge today's position by. */
export const MAX_AGE_YEARS = 3;
const TOO_OLD = "Latest figure is more than three years old";

/** `year` is the year the checks are made in; it defaults to the current one. */
export function pressureChecks(series: CountrySeries[], incomeGroup: string | null = null, year: number = new Date().getUTCFullYear()): PressureCheck[] {
  const highIncome = incomeGroup === "High income";
  const fresh = (period: string) => Number(period.slice(0, 4)) >= year - MAX_AGE_YEARS;
  const out: PressureCheck[] = RULES.map((r) => {
    let s = find(series, r.indicator);
    let p = last(s);
    if (r.fallback && !(p && fresh(p.period))) {
      const other = find(series, r.fallback);
      const q = last(other);
      if (q && (!p || q.period > p.period)) [s, p] = [other, q];
    }
    const base = { id: r.id, label: r.label, rule: r.rule, indicator: s?.indicator.id ?? r.indicator, value: p?.value ?? null, period: p?.period ?? null, frequency: s?.frequency ?? null };
    if (highIncome && RESERVE_RULES.has(r.id)) return { ...base, triggered: null, skipped: "Not applied to high-income economies" };
    if (p && !fresh(p.period)) return { ...base, triggered: null, skipped: TOO_OLD };
    return { ...base, triggered: p ? r.test(p.value) : null };
  });
  // Credit boom: private credit up by more than 15 points of GDP in three years.
  const credit = find(series, "private_credit_gdp");
  const now = last(credit);
  const then = now && credit ? actual(credit.points).find((p) => p.period === `${Number(now.period.slice(0, 4)) - 3}${now.period.slice(4)}`) : undefined;
  out.push({
    id: "credit_boom", label: "Fast build-up of private credit", rule: "credit to households and companies up more than 15 points of GDP in three years", indicator: "private_credit_gdp",
    value: now && then ? Number((now.value - then.value).toFixed(1)) : null, period: now && then ? now.period : null, frequency: credit?.frequency ?? null,
    triggered: now && then && fresh(now.period) ? now.value - then.value > 15 : null,
    ...(now && then && !fresh(now.period) ? { skipped: TOO_OLD } : {})
  });
  return out;
}

// ---------- years that looked like now ----------

export interface Analogue {
  year: number;
  growth: number;
  inflation: number;
  /** What the following year brought. */
  nextGrowth: number;
  nextInflation: number;
}
export interface Analogues {
  year: number;
  growth: number;
  inflation: number;
  matches: Analogue[];
}

export const ANALOGUE_NOTE =
  "The three earlier years in this country's own record whose growth and inflation were closest to the latest year, measured against how much each usually varies. " +
  "What followed then is history, not a forecast: the world around the country was different each time.";

export function analogues(growth: WorldPoint[], inflation: WorldPoint[]): Analogues | null {
  const g = new Map(actual(growth).map((p) => [Number(p.period.slice(0, 4)), p.value]));
  const i = new Map(actual(inflation).map((p) => [Number(p.period.slice(0, 4)), p.value]));
  const years = [...g.keys()].filter((y) => i.has(y)).sort((a, b) => a - b);
  if (years.length < 12) return null;
  const year = years[years.length - 1];
  const sd = (values: number[]) => {
    const m = values.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / values.length);
  };
  const sg = sd(years.map((y) => g.get(y)!));
  const si = sd(years.map((y) => i.get(y)!));
  if (!(sg > 0) || !(si > 0)) return null;
  const matches = years
    .filter((y) => y < year - 1 && g.has(y + 1) && i.has(y + 1))
    .map((y) => ({ y, d: Math.hypot((g.get(y)! - g.get(year)!) / sg, (i.get(y)! - i.get(year)!) / si) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3)
    .map(({ y }) => ({ year: y, growth: g.get(y)!, inflation: i.get(y)!, nextGrowth: g.get(y + 1)!, nextInflation: i.get(y + 1)! }));
  return { year, growth: g.get(year)!, inflation: i.get(year)!, matches };
}

// ---------- projections compared ----------

export interface ProjectionRow {
  measure: "growth" | "inflation" | "unemployment";
  label: string;
  year: number;
  imf: number | null;
  oecd: number | null;
}

const PAIRS = [
  ["growth", "GDP growth", "weo_gdp_growth", "oecd_gdp_growth"],
  ["inflation", "Inflation", "weo_inflation", "oecd_inflation"],
  ["unemployment", "Unemployment", "weo_unemployment", "oecd_unemployment"]
] as const;

/** The IMF's and the OECD's projections for the same years, where at least one of them has one. */
export function compareProjections(series: CountrySeries[]): ProjectionRow[] {
  const out: ProjectionRow[] = [];
  for (const [measure, label, imfId, oecdId] of PAIRS) {
    const projected = (id: string) => new Map((find(series, id)?.points ?? []).filter((p) => p.forecast).map((p) => [Number(p.period.slice(0, 4)), p.value]));
    const imf = projected(imfId);
    const oecd = projected(oecdId);
    if (oecd.size === 0) continue; // nothing to compare the IMF with
    for (const year of [...new Set([...imf.keys(), ...oecd.keys()])].sort().slice(0, 2)) {
      out.push({ measure, label, year, imf: imf.get(year) ?? null, oecd: oecd.get(year) ?? null });
    }
  }
  return out;
}

// ---------- current-quarter growth estimate ----------

export interface NowcastTrack {
  /** Past quarters the method was tested on, each estimated using only earlier quarters. */
  tested: number;
  /** Typical error (root mean square), in percentage points of quarterly growth. */
  error: number;
  errorNoChange: number;
  errorAverage: number;
}
export interface Nowcast {
  status: "estimate" | "not_better" | "no_new_data" | "too_short";
  /** The quarter being estimated. */
  quarter: string | null;
  estimate: number | null;
  /** Months of industrial production on file for that quarter. */
  months: number;
  track: NowcastTrack | null;
}

export const NOWCAST_METHOD =
  "Quarterly GDP growth is related to the change in industrial production over the same quarter, using a straight-line fit on this country's own history. " +
  "The method was replayed over past quarters, each time using only what came before, and its typical error compared with two simple guesses: " +
  "'same as last quarter' and 'the long-run average'. An estimate is shown only where the method beat both by at least 5%. Quarters in 2020 and 2021 are left out of the test and the fit because the pandemic swings swamp everything else.";

export const MIN_TESTED = 16;
const MIN_FIT = 20;
const quarterOf = (period: string) => `${period.slice(0, 4)}-${String(Math.floor((Number(period.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
const pandemic = (quarter: string) => quarter >= "2020-01-01" && quarter < "2022-01-01";

function fit(xs: number[], ys: number[]): { a: number; b: number } | null {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  const sxx = xs.reduce((s, v) => s + (v - mx) ** 2, 0);
  if (!(sxx > 0)) return null;
  const b = xs.reduce((s, v, i) => s + (v - mx) * (ys[i] - my), 0) / sxx;
  return { a: my - b * mx, b };
}

/**
 * Estimate growth for the first quarter that has industrial production but no GDP figure yet.
 * Returns the track record whether or not the estimate is good enough to show.
 */
export function nowcast(gdp: WorldPoint[], production: WorldPoint[]): Nowcast {
  const none = (status: Nowcast["status"]): Nowcast => ({ status, quarter: null, estimate: null, months: 0, track: null });
  const growth = new Map(actual(gdp).map((p) => [p.period, p.value]));
  const byQuarter = new Map<string, number[]>();
  for (const p of actual(production)) byQuarter.set(quarterOf(p.period), [...(byQuarter.get(quarterOf(p.period)) ?? []), p.value]);
  const quarters = [...byQuarter.keys()].sort();
  const average = (q: string) => byQuarter.get(q)!.reduce((s, v) => s + v, 0) / byQuarter.get(q)!.length;
  // Change in average production from the quarter before, in percent.
  const change = (index: number) => (index > 0 && average(quarters[index - 1]) !== 0 ? (average(quarters[index]) / average(quarters[index - 1]) - 1) * 100 : null);

  const rows = quarters.flatMap((q, index) => {
    const x = change(index);
    const y = growth.get(q);
    return x == null || y === undefined || byQuarter.get(q)!.length < 3 || pandemic(q) ? [] : [{ q, x, y }];
  });
  if (rows.length < MIN_FIT + MIN_TESTED) return none("too_short");

  let model = 0, same = 0, mean = 0, tested = 0;
  for (let t = MIN_FIT; t < rows.length; t++) {
    const past = rows.slice(0, t);
    const f = fit(past.map((r) => r.x), past.map((r) => r.y));
    if (!f) continue;
    const y = rows[t].y;
    model += (f.a + f.b * rows[t].x - y) ** 2;
    same += (rows[t - 1].y - y) ** 2;
    mean += (past.reduce((s, r) => s + r.y, 0) / past.length - y) ** 2;
    tested += 1;
  }
  if (tested < MIN_TESTED) return none("too_short");
  const track: NowcastTrack = { tested, error: Math.sqrt(model / tested), errorNoChange: Math.sqrt(same / tested), errorAverage: Math.sqrt(mean / tested) };

  const targetIndex = quarters.findIndex((q) => !growth.has(q) && q > rows[rows.length - 1].q);
  const months = targetIndex >= 0 ? byQuarter.get(quarters[targetIndex])!.length : 0;
  if (targetIndex < 0) return { status: "no_new_data", quarter: null, estimate: null, months: 0, track };
  const quarter = quarters[targetIndex];
  if (track.error > Math.min(track.errorNoChange, track.errorAverage) * 0.95) return { status: "not_better", quarter, estimate: null, months, track };
  const f = fit(rows.map((r) => r.x), rows.map((r) => r.y));
  const x = change(targetIndex);
  if (!f || x == null) return { status: "no_new_data", quarter, estimate: null, months, track };
  return { status: "estimate", quarter, estimate: f.a + f.b * x, months, track };
}
