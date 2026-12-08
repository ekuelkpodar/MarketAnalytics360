import { DatasetInfo } from "./observedTypes";
import { ChangeItem, IndicatorFormat, IndicatorState, median, WorldPoint, WorldStatus } from "./world";

// The global dashboard: a few headline numbers, how widespread each development is, a summary
// by region and every economy placed by growth and inflation against its own past. Medians and
// shares are calculated here and say so; world totals are the publisher's.

export interface CountrySeriesLite {
  iso3: string;
  name: string;
  region: string | null;
  points: WorldPoint[];
}

export interface Headline {
  id: string;
  label: string;
  value: number;
  format: IndicatorFormat;
  period: string;
  frequency: string;
  /** The comparison value and what it is, for example the value a year earlier. */
  previous: { value: number; label: string } | null;
  note: string;
  state: IndicatorState;
  /** Opens this indicator in the world view. */
  indicator: string | null;
}

export interface BreadthLine {
  id: string;
  label: string;
  detail: string;
  frequency: "monthly" | "quarterly";
  /** value is the share of reporting economies, in percent; count is how many reported. */
  points: { period: string; value: number; count: number }[];
}

export interface RegionRow {
  region: string;
  economies: number;
  growth: number | null;
  growthBefore: number | null;
  inflation: number | null;
  policyRate: number | null;
  unemployment: number | null;
  /** Share of the region's economies whose growth projection is below the previous year's outcome. */
  slowing: number | null;
}

export interface CyclePoint {
  iso3: string;
  name: string;
  region: string | null;
  growth: number;
  inflation: number;
  /** Difference from the economy's own average over the ten years before. */
  growthGap: number;
  inflationGap: number;
}

/** One central bank: where its rate stands and what it has done over the past twelve months. */
export interface PolicyRow {
  iso3: string;
  name: string;
  rate: number;
  period: string;
  /** The most recent month in which the rate changed, and by how much. Null when it has not changed in the record on file. */
  lastMove: { period: string; change: number } | null;
  /** Months in the past twelve with a rise or a cut, and the net change over them. Null without a value twelve months back. */
  rises: number;
  cuts: number;
  yearChange: number | null;
  stance: "raising" | "cutting" | "on hold";
}

export interface WorldSummary {
  status: WorldStatus;
  headlines: Headline[];
  breadth: BreadthLine[];
  regions: RegionRow[];
  cycle: { year: number | null; points: CyclePoint[] };
  policy: PolicyRow[];
  changes: ChangeItem[];
  datasets: DatasetInfo[];
}

const actual = (points: WorldPoint[]) => points.filter((p) => !p.forecast);

const shift = (period: string, months: number) => {
  const d = new Date(`${period}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
};

export const MIN_BREADTH = 10;

/**
 * For each period, the share of economies that pass a test, among those with the values the
 * test needs. `lagMonths` compares each value with the one that many months earlier; 0 tests
 * the level alone. Periods with fewer than ten reporting economies are left out.
 */
export function breadth(series: CountrySeriesLite[], lagMonths: number, test: (now: number, then: number) => boolean, since: string): { period: string; value: number; count: number }[] {
  const tally = new Map<string, { yes: number; all: number }>();
  for (const s of series) {
    const byPeriod = new Map(actual(s.points).map((p) => [p.period, p.value]));
    for (const [period, now] of byPeriod) {
      if (period < since) continue;
      const then = lagMonths ? byPeriod.get(shift(period, lagMonths)) : now;
      if (then === undefined) continue;
      const t = tally.get(period) ?? { yes: 0, all: 0 };
      t.all += 1;
      if (test(now, then)) t.yes += 1;
      tally.set(period, t);
    }
  }
  const out = [...tally.entries()].filter(([, t]) => t.all >= MIN_BREADTH).sort((a, b) => a[0].localeCompare(b[0]));
  // The newest periods fill in as countries report; stop where coverage falls below two thirds of the usual.
  const usual = median(out.map(([, t]) => t.all)) ?? 0;
  while (out.length && out[out.length - 1][1].all < usual * (2 / 3)) out.pop();
  return out.map(([period, t]) => ({ period, value: (t.yes / t.all) * 100, count: t.all }));
}

/** The middle of the economies' latest values, and of their values a year before that, for economies reporting within six months of the newest. */
export function medianLatest(series: CountrySeriesLite[], lagMonths = 12): { period: string; value: number; before: number | null; count: number } | null {
  const latest = series.flatMap((s) => {
    const a = actual(s.points);
    return a.length ? [{ s, last: a[a.length - 1] }] : [];
  });
  const newest = latest.map((x) => x.last.period).sort().pop();
  if (!newest) return null;
  const fresh = latest.filter((x) => x.last.period >= shift(newest, 6));
  const before = fresh.flatMap((x) => {
    const p = x.s.points.find((q) => q.period === shift(x.last.period, lagMonths));
    return p ? [p.value] : [];
  });
  return { period: newest, value: median(fresh.map((x) => x.last.value))!, before: before.length >= fresh.length / 2 ? median(before) : null, count: fresh.length };
}

/** The value for one year and the year before it. */
const yearValue = (points: WorldPoint[], year: number) => points.find((p) => p.period === `${year}-01-01`)?.value ?? null;

export const MIN_HISTORY_YEARS = 7;

/** Each economy's growth and inflation for a year, against its own average over the ten years before. */
export function cyclePoints(growth: CountrySeriesLite[], inflation: CountrySeriesLite[], year: number): CyclePoint[] {
  const gap = (points: WorldPoint[]) => {
    const now = yearValue(points, year);
    const past = points.filter((p) => p.period < `${year}-01-01` && p.period >= `${year - 10}-01-01`).map((p) => p.value);
    return now == null || past.length < MIN_HISTORY_YEARS ? null : { now, gap: now - past.reduce((a, b) => a + b, 0) / past.length };
  };
  const other = new Map(inflation.map((s) => [s.iso3, s]));
  return growth.flatMap((g) => {
    const i = other.get(g.iso3);
    const a = gap(g.points);
    const b = i ? gap(i.points) : null;
    return a && b ? [{ iso3: g.iso3, name: g.name, region: g.region, growth: a.now, inflation: b.now, growthGap: a.gap, inflationGap: b.gap }] : [];
  });
}

export const QUADRANTS = [
  { id: "hot", label: "Faster growth, higher inflation than usual", test: (p: CyclePoint) => p.growthGap >= 0 && p.inflationGap >= 0 },
  { id: "goldilocks", label: "Faster growth, lower inflation than usual", test: (p: CyclePoint) => p.growthGap >= 0 && p.inflationGap < 0 },
  { id: "stagflation", label: "Slower growth, higher inflation than usual", test: (p: CyclePoint) => p.growthGap < 0 && p.inflationGap >= 0 },
  { id: "cool", label: "Slower growth, lower inflation than usual", test: (p: CyclePoint) => p.growthGap < 0 && p.inflationGap < 0 }
] as const;

export function regionRows(input: {
  growth: CountrySeriesLite[]; inflation: CountrySeriesLite[]; unemployment: CountrySeriesLite[]; policy: CountrySeriesLite[]; year: number;
}): RegionRow[] {
  const regions = [...new Set(input.growth.map((s) => s.region).filter((r): r is string => Boolean(r)))].sort();
  const at = (list: CountrySeriesLite[], region: string, year: number) =>
    list.filter((s) => s.region === region).flatMap((s) => {
      const v = yearValue(s.points, year);
      return v == null ? [] : [v];
    });
  return regions.map((region) => {
    const now = at(input.growth, region, input.year);
    const pairs = input.growth.filter((s) => s.region === region).flatMap((s) => {
      const a = yearValue(s.points, input.year);
      const b = yearValue(s.points, input.year - 1);
      return a == null || b == null ? [] : [a < b];
    });
    const rates = input.policy.filter((s) => s.region === region);
    return {
      region,
      economies: now.length,
      growth: median(now),
      growthBefore: median(at(input.growth, region, input.year - 1)),
      inflation: median(at(input.inflation, region, input.year)),
      unemployment: median(at(input.unemployment, region, input.year)),
      policyRate: rates.length >= 3 ? medianLatest(rates)?.value ?? null : null,
      slowing: pairs.length ? (pairs.filter(Boolean).length / pairs.length) * 100 : null
    };
  });
}

/**
 * What each central bank has done lately, from month-end policy rates. The stance is the
 * direction of its most recent move if that move was within the past six months, otherwise
 * "on hold". Banks whose latest figure is more than three months behind the newest are left out.
 */
export function policyTracker(series: CountrySeriesLite[]): PolicyRow[] {
  const latest = series.map((s) => actual(s.points)).filter((p) => p.length > 0);
  const newest = latest.map((p) => p[p.length - 1].period).sort().pop();
  if (!newest) return [];
  return series
    .flatMap((s) => {
      const points = actual(s.points);
      const last = points[points.length - 1];
      if (!last || last.period < shift(newest, 3)) return [];
      const yearStart = shift(last.period, 12);
      let lastMove: PolicyRow["lastMove"] = null;
      let rises = 0;
      let cuts = 0;
      for (let i = 1; i < points.length; i++) {
        const change = Number((points[i].value - points[i - 1].value).toFixed(4));
        if (change === 0) continue;
        lastMove = { period: points[i].period, change };
        if (points[i].period > yearStart) change > 0 ? (rises += 1) : (cuts += 1);
      }
      const before = points.find((p) => p.period === yearStart);
      const recent = lastMove && lastMove.period >= shift(last.period, 5) ? lastMove : null;
      const row: PolicyRow = {
        iso3: s.iso3, name: s.name, rate: last.value, period: last.period, lastMove, rises, cuts,
        yearChange: before ? Number((last.value - before.value).toFixed(4)) : null,
        stance: recent ? (recent.change > 0 ? "raising" : "cutting") : "on hold"
      };
      return [row];
    })
    .sort((a, b) => (b.lastMove?.period ?? "").localeCompare(a.lastMove?.period ?? "") || a.name.localeCompare(b.name));
}
