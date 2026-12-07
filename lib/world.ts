import type { Analogues, Nowcast, PressureCheck, ProjectionRow } from "./insights";
import catalog from "../data/registry/global_indicators.json";
import { DatasetInfo } from "./observedTypes";

export type IndicatorFormat = "percent" | "usd" | "number" | "rate" | "price";
export type IndicatorState = "observed" | "estimated" | "forecast" | "derived";

export interface Indicator {
  id: string;
  label: string;
  short: string;
  unit: string;
  format: IndicatorFormat;
  category: string;
  dataset: string;
  sourceCode: string;
  infoState: IndicatorState;
  description: string;
  /** Present when the value is calculated here: the first indicator minus the second, period by period. */
  derived?: { minus: [string, string] };
}

export const INDICATORS = catalog.indicators as Indicator[];
export const indicatorById = (id: string): Indicator | undefined => INDICATORS.find((i) => i.id === id);
export const INDICATOR_CATEGORIES = [...new Set(INDICATORS.map((i) => i.category))];

export interface WorldPoint {
  /** First day of the period, ISO date. */
  period: string;
  value: number;
  /** True when the publisher marks the value as a projection. */
  forecast?: boolean;
  /** How many earlier published versions of this value are on file. */
  revisions: number;
}

export interface Country {
  iso3: string;
  name: string;
  region: string | null;
  incomeGroup: string | null;
  isAggregate: boolean;
}

export interface CountryValue extends Country {
  frequency: "monthly" | "quarterly" | "annual";
  unit: string;
  /** The value the view is about: the latest published one, or for outlook indicators the first projected year. */
  current: WorldPoint;
  /** The value one period before `current`, when on file. */
  previous: WorldPoint | null;
  /** Recent history, oldest first, ending at `current`. */
  recent: WorldPoint[];
}

export type WorldStatus = "ok" | "no_data" | "not_connected" | "error";

export interface WorldOverview {
  status: WorldStatus;
  indicator: Indicator | null;
  dataset: DatasetInfo | null;
  /** The "as known on" date the values were read for; null means the latest. */
  asOf: string | null;
  countries: CountryValue[];
  aggregates: CountryValue[];
  /** Economies left out because their newest value is much older than the newest on file. */
  outdated: { iso3: string; name: string; period: string }[];
}

export interface CountrySeries {
  indicator: Indicator;
  unit: string;
  frequency: "monthly" | "quarterly" | "annual";
  points: WorldPoint[];
}

export type CyclePhase = "expansion" | "slowdown" | "downturn" | "recovery";
export interface CyclePosition {
  phase: CyclePhase;
  year: number;
  growth: number;
  previous: number;
  average: number;
  averageYears: number;
}

export interface SectorProfiles {
  sector: "agriculture" | "industry" | "services";
  profiles: { id: string; name: string }[];
}

export interface CountryDetail {
  status: WorldStatus;
  country: Country | null;
  asOf: string | null;
  series: CountrySeries[];
  cycle: CyclePosition | null;
  datasets: DatasetInfo[];
  conditions: Condition[];
  pressure: PressureCheck[];
  analogues: Analogues | null;
  projections: ProjectionRow[];
  nowcast: Nowcast | null;
  scorecard: Scorecard | null;
  trade: CountryTrade | null;
  industries: CountryIndustries[];
  /** Industry profiles grouped by the broad sector their ISIC classes fall in. */
  sectors: SectorProfiles[];
}

export interface CompareResult {
  status: WorldStatus;
  indicator: Indicator | null;
  dataset: DatasetInfo | null;
  asOf: string | null;
  series: { country: Country; unit: string; frequency: CountrySeries["frequency"]; points: WorldPoint[] }[];
}

export interface ChangeItem {
  kind: "policy_rate" | "commodity" | "unusual" | "revision" | "refresh";
  title: string;
  detail: string;
  period: string | null;
  /** Sort key: larger means more notable within its kind. */
  size: number;
  countryIso3?: string;
}

export interface Commodity {
  key: string;
  name: string;
  unit: string;
  latest: WorldPoint;
  monthChange: number | null;
  yearChange: number | null;
  recent: WorldPoint[];
}

export interface WorldPulse {
  status: WorldStatus;
  changes: ChangeItem[];
  commodities: Commodity[];
  commodityDataset: DatasetInfo | null;
  datasets: DatasetInfo[];
}

// ---------- formatting ----------

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 });
const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumSignificantDigits: 3 });

export function formatIndicator(format: IndicatorFormat, value: number): string {
  if (format === "percent") return `${value.toFixed(1)}%`;
  if (format === "rate") return `${value.toFixed(2)}%`;
  if (format === "usd") return compactUsd.format(value);
  if (format === "price") return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return Math.abs(value) >= 10000 ? compact.format(value) : value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatWorldPeriod(period: string, frequency: string): string {
  const [y, m] = period.split("-").map(Number);
  if (frequency === "annual") return String(y);
  if (frequency === "quarterly") return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
  return `${MONTHS[m - 1]} ${y}`;
}

/** Percent change between two values; null when the base is zero or missing. */
export function percentChange(from: number | null | undefined, to: number | null | undefined): number | null {
  if (from == null || to == null || from === 0) return null;
  return ((to - from) / Math.abs(from)) * 100;
}

/** How far behind the newest period a value may be and still be shown beside it: three years for annual data, six months otherwise. */
export function oldestComparable(newest: string, frequency: string): string {
  const d = new Date(`${newest}T00:00:00Z`);
  if (frequency === "annual") d.setUTCFullYear(d.getUTCFullYear() - 3);
  else d.setUTCMonth(d.getUTCMonth() - 6);
  return d.toISOString().slice(0, 10);
}

// ---------- derived views ----------

/**
 * Which value a world view shows for a series. Observed indicators show the latest published
 * value. Outlook indicators show the first projected year, because that is the year in progress.
 */
export function pickCurrent(points: WorldPoint[], infoState: IndicatorState): { current: WorldPoint; previous: WorldPoint | null } | null {
  if (points.length === 0) return null;
  let index = points.length - 1;
  if (infoState === "forecast") {
    const firstForecast = points.findIndex((p) => p.forecast);
    if (firstForecast >= 0) index = firstForecast;
  }
  return { current: points[index], previous: index > 0 ? points[index - 1] : null };
}

/** Share of a total, in percent. Null when the total is missing or zero. */
export function shareOf(value: number, total: number | null | undefined): number | null {
  return total ? (value / total) * 100 : null;
}

/** Rebase each series to 100 at the first period all of them have. Returns null when there is no common period. */
export function indexSeries<T extends { points: WorldPoint[] }>(series: T[]): { base: string; series: (T & { points: WorldPoint[] })[] } | null {
  if (series.length === 0) return null;
  const common = series
    .map((s) => new Set(s.points.filter((p) => p.value !== 0).map((p) => p.period)))
    .reduce((a, b) => new Set([...a].filter((p) => b.has(p))));
  const base = [...common].sort()[0];
  if (!base) return null;
  return {
    base,
    series: series.map((s) => {
      const b = s.points.find((p) => p.period === base)!.value;
      return { ...s, points: s.points.filter((p) => p.period >= base).map((p) => ({ ...p, value: (p.value / b) * 100 })) };
    })
  };
}

export const CYCLE_METHOD =
  "Derived from IMF real GDP growth. The latest year that is not a projection is compared with the country's own average over the " +
  "previous ten years (above or below) and with the year before (rising or falling). Above and rising is expansion; above and falling " +
  "is slowdown; below and falling is downturn; below and rising is recovery. It describes one growth figure, not the whole economy, " +
  "and the latest year is itself an IMF estimate that may be revised.";

export const CYCLE_LABELS: Record<CyclePhase, { label: string; detail: string }> = {
  expansion: { label: "Expansion", detail: "Growth above its ten-year average and rising" },
  slowdown: { label: "Slowdown", detail: "Growth above its ten-year average but falling" },
  downturn: { label: "Downturn", detail: "Growth below its ten-year average and falling" },
  recovery: { label: "Recovery", detail: "Growth below its ten-year average but rising" }
};

/** See CYCLE_METHOD. Needs the latest actual year, the year before, and at least five earlier years. */
export function cyclePosition(points: WorldPoint[]): CyclePosition | null {
  const actual = points.filter((p) => !p.forecast);
  if (actual.length < 7) return null;
  const last = actual[actual.length - 1];
  const prev = actual[actual.length - 2];
  const year = Number(last.period.slice(0, 4));
  if (Number(prev.period.slice(0, 4)) !== year - 1) return null;
  const earlier = actual.slice(0, -1).slice(-10);
  if (earlier.length < 5) return null;
  const average = earlier.reduce((sum, p) => sum + p.value, 0) / earlier.length;
  const above = last.value >= average;
  const rising = last.value >= prev.value;
  const phase: CyclePhase = above ? (rising ? "expansion" : "slowdown") : rising ? "recovery" : "downturn";
  return { phase, year, growth: last.value, previous: prev.value, average, averageYears: earlier.length };
}

// ---------- heatmap scale ----------

export interface ScaleBin {
  /** Inclusive lower bound and exclusive upper bound (the last bin includes its upper bound). */
  from: number;
  to: number;
  color: string;
  /** True when the fill is dark enough to need light text. */
  dark: boolean;
}

const SEQUENTIAL = [
  { color: "#cce3fd", dark: false },
  { color: "#84b9f3", dark: false },
  { color: "#338ced", dark: true },
  { color: "#1b64be", dark: true },
  { color: "#0e3d7e", dark: true }
];
const NEGATIVE = [
  { color: "#d93a3b", dark: true },
  { color: "#f7c1c1", dark: false }
];
const POSITIVE = [
  { color: "#b6d5f8", dark: false },
  { color: "#257de0", dark: true }
];

function quantileBins(sorted: number[], steps: { color: string; dark: boolean }[]): ScaleBin[] {
  if (sorted.length === 0) return [];
  const cuts = steps.map((_, i) => sorted[Math.min(sorted.length - 1, Math.floor((i * sorted.length) / steps.length))]);
  const bins: ScaleBin[] = [];
  steps.forEach((step, i) => {
    const from = cuts[i];
    const to = i === steps.length - 1 ? sorted[sorted.length - 1] : cuts[i + 1];
    if (i > 0 && from === cuts[i - 1] && bins.length > 0) return; // too few distinct values for this step
    bins.push({ from, to, ...step });
  });
  return bins;
}

/**
 * Color bins for a set of country values. Values are split into groups of equal size, so a few
 * extreme countries do not flatten the rest. When a meaningful share is negative the scale has
 * two arms that meet at zero; otherwise it is one hue from light (low) to dark (high).
 */
export function buildScale(values: number[]): { diverging: boolean; bins: ScaleBin[] } {
  const sorted = [...values].sort((a, b) => a - b);
  const negatives = sorted.filter((v) => v < 0);
  if (negatives.length >= Math.max(2, sorted.length * 0.05)) {
    const positives = sorted.filter((v) => v >= 0);
    const neg = quantileBins(negatives, NEGATIVE);
    const pos = quantileBins(positives, POSITIVE);
    if (neg.length) neg[neg.length - 1].to = 0;
    if (pos.length) pos[0].from = 0;
    return { diverging: true, bins: [...neg, ...pos] };
  }
  return { diverging: false, bins: quantileBins(sorted, SEQUENTIAL) };
}

export function binFor(bins: ScaleBin[], value: number): ScaleBin | null {
  for (let i = bins.length - 1; i >= 0; i--) if (value >= bins[i].from) return bins[i];
  return bins[0] ?? null;
}

/** Fixed order; a country keeps its color for as long as it stays selected. */
export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"];
export const MAX_COMPARE = SERIES_COLORS.length;

// ---------- export ----------

const csvCell = (v: string | number | null) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function overviewToCsv(overview: WorldOverview): string {
  const ind = overview.indicator;
  const rows: (string | number | null)[][] = [["iso3", "name", "region", "group", "indicator", "unit", "period", "value", "kind", "previous_period", "previous_value", "source", "as_known_on"]];
  for (const c of [...overview.countries, ...overview.aggregates]) {
    rows.push([
      c.iso3, c.name, c.region, c.isAggregate ? "yes" : "no", ind?.label ?? "", c.unit, c.current.period, c.current.value,
      c.current.forecast ? "forecast" : ind?.infoState ?? "", c.previous?.period ?? null, c.previous?.value ?? null,
      overview.dataset?.attribution ?? "", overview.asOf ?? "latest"
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

// ---------- calculated indicators ----------

/** First series minus the second, for periods both have. Projections are left out. */
export function subtractSeries(a: WorldPoint[], b: WorldPoint[]): WorldPoint[] {
  const other = new Map(b.filter((p) => !p.forecast).map((p) => [p.period, p.value]));
  return a
    .filter((p) => !p.forecast && other.has(p.period))
    .map((p) => ({ period: p.period, value: Number((p.value - other.get(p.period)!).toFixed(4)), revisions: 0 }));
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ---------- current conditions ----------

export type ConditionId = "growth" | "prices" | "jobs" | "production" | "credit" | "outlook";
export interface Condition {
  id: ConditionId;
  label: string;
  indicator: Indicator;
  frequency: CountrySeries["frequency"];
  period: string;
  value: number;
  /** The value one year earlier, when on file. */
  yearAgo: number | null;
  /** Average of the ten years before the latest period, when at least five years are on file. */
  average: number | null;
  direction: "up" | "down" | "flat" | null;
}

/** Which monthly or quarterly indicator stands for each part of the cycle, in display order. */
export const CONDITION_SOURCES: { id: ConditionId; label: string; indicator: string }[] = [
  { id: "growth", label: "Growth", indicator: "gdp_growth_quarterly" },
  { id: "prices", label: "Prices", indicator: "cpi_inflation" },
  { id: "jobs", label: "Jobs", indicator: "unemployment_monthly" },
  { id: "production", label: "Production", indicator: "industrial_production" },
  { id: "credit", label: "Credit", indicator: "private_credit_gdp" },
  { id: "outlook", label: "Leading indicator", indicator: "leading_indicator" }
];

export const CONDITIONS_METHOD =
  "Each reading is the latest published value, set beside the value a year earlier and the average of the previous ten years. " +
  "'Up' and 'down' compare with a year earlier and say nothing about whether the change is good or bad. " +
  "Indicators a country does not publish through these sources are left out.";

const shiftYears = (period: string, years: number) => `${Number(period.slice(0, 4)) - years}${period.slice(4)}`;

export function conditionOf(id: ConditionId, label: string, s: CountrySeries): Condition | null {
  const actual = s.points.filter((p) => !p.forecast);
  const last = actual[actual.length - 1];
  if (!last) return null;
  const yearAgo = actual.find((p) => p.period === shiftYears(last.period, 1))?.value ?? null;
  const window = actual.filter((p) => p.period < last.period && p.period >= shiftYears(last.period, 10));
  const perYear = s.frequency === "monthly" ? 12 : s.frequency === "quarterly" ? 4 : 1;
  const average = window.length >= perYear * 5 ? window.reduce((sum, p) => sum + p.value, 0) / window.length : null;
  const diff = yearAgo == null ? null : last.value - yearAgo;
  const direction = diff == null ? null : Math.abs(diff) < 0.05 ? "flat" : diff > 0 ? "up" : "down";
  return { id, label, indicator: s.indicator, frequency: s.frequency, period: last.period, value: last.value, yearAgo, average, direction };
}

export function conditions(series: CountrySeries[]): Condition[] {
  return CONDITION_SOURCES.flatMap(({ id, label, indicator }) => {
    const s = series.find((x) => x.indicator.id === indicator);
    const c = s ? conditionOf(id, label, s) : null;
    return c ? [c] : [];
  });
}

// ---------- scorecard against peers ----------

export interface ScoreRow {
  indicator: Indicator;
  frequency: string;
  period: string;
  value: number;
  peerMedian: number;
  /** Number of peers with a comparable value, this country included. */
  peers: number;
  /** 1 is the highest value in the group. */
  rank: number;
}
export interface Scorecard {
  /** What the peers have in common, for example "High income". */
  group: string;
  basis: "income group" | "region";
  rows: ScoreRow[];
}

export const MIN_PEERS = 5;

/** Rank among peers, 1 being the highest value. Null when too few peers have a value. */
export function scoreAgainst(value: number, peerValues: number[]): { peerMedian: number; peers: number; rank: number } | null {
  if (peerValues.length < MIN_PEERS) return null;
  return { peerMedian: median(peerValues)!, peers: peerValues.length, rank: peerValues.filter((v) => v > value).length + 1 };
}

// ---------- trade and industries by country ----------

export interface TradeSide {
  total: number | null;
  /** Share of the total going to (or coming from) the largest partner and the largest three. */
  topShare: number | null;
  topThreeShare: number | null;
  partners: { iso3: string; name: string; value: number; share: number | null }[];
  products: { code: string; name: string; value: number; share: number | null }[];
}
export interface CountryTrade {
  year: number;
  exports: TradeSide;
  imports: TradeSide;
  dataset: DatasetInfo | null;
}
export interface CountryIndustries {
  measure: "employment" | "value_added";
  year: number;
  unit: string;
  total: number | null;
  rows: { code: string; title: string; value: number; share: number | null; flag: string | null }[];
  dataset: DatasetInfo | null;
}

// ---------- two indicators together ----------

export interface ScatterPoint {
  iso3: string;
  name: string;
  region: string | null;
  incomeGroup: string | null;
  x: number;
  y: number;
  xPeriod: string;
  yPeriod: string;
}

export function pairCountries(x: CountryValue[], y: CountryValue[]): ScatterPoint[] {
  const other = new Map(y.map((c) => [c.iso3, c]));
  return x.flatMap((c) => {
    const o = other.get(c.iso3);
    return o
      ? [{ iso3: c.iso3, name: c.name, region: c.region, incomeGroup: c.incomeGroup, x: c.current.value, y: o.current.value, xPeriod: c.current.period, yPeriod: o.current.period }]
      : [];
  });
}

/** Pearson correlation. Null with fewer than ten points or no variation. */
export function correlation(points: { x: number; y: number }[]): number | null {
  const n = points.length;
  if (n < 10) return null;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const p of points) {
    sxy += (p.x - mx) * (p.y - my);
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

// ---------- unusual moves ----------

export const UNUSUAL_THRESHOLD = 3;
const MIN_HISTORY = 36;

/**
 * How unusual the latest period-to-period change is against the series' own history, in
 * standard deviations of earlier changes. Null when there is too little history or no variation.
 */
export function unusualMove(points: WorldPoint[], relative: boolean): { z: number; change: number; latest: WorldPoint; previous: WorldPoint } | null {
  const actual = points.filter((p) => !p.forecast);
  if (actual.length < MIN_HISTORY + 2) return null;
  const changes: number[] = [];
  for (let i = 1; i < actual.length; i++) {
    const from = actual[i - 1].value;
    if (relative && from === 0) return null;
    changes.push(relative ? ((actual[i].value - from) / Math.abs(from)) * 100 : actual[i].value - from);
  }
  const last = changes[changes.length - 1];
  const earlier = changes.slice(0, -1);
  const mean = earlier.reduce((s, v) => s + v, 0) / earlier.length;
  const sd = Math.sqrt(earlier.reduce((s, v) => s + (v - mean) ** 2, 0) / earlier.length);
  if (!(sd > 0)) return null;
  return { z: (last - mean) / sd, change: last, latest: actual[actual.length - 1], previous: actual[actual.length - 2] };
}

// ---------- country groups ----------

export interface CountryGroup {
  id: string;
  name: string;
  members: string[];
}

/** Groups built from the World Bank's own regions and income groups, largest first. */
export function standardGroups(countries: Country[]): CountryGroup[] {
  const by = new Map<string, CountryGroup>();
  for (const c of countries) {
    for (const [kind, name] of [["region", c.region], ["income", c.incomeGroup]] as const) {
      if (!name) continue;
      const id = `${kind}:${name}`;
      if (!by.has(id)) by.set(id, { id, name, members: [] });
      by.get(id)!.members.push(c.iso3);
    }
  }
  return [...by.values()].sort((a, b) => a.id.localeCompare(b.id));
}

// ---------- units and ticks ----------

/** Turn "thousand persons" or "million EUR" into a plain count and the unit that is left. */
export function plainUnit(value: number, unit: string): { value: number; unit: string } {
  const m = /^(thousand|million)\s+(.*)$/.exec(unit);
  return m ? { value: value * (m[1] === "thousand" ? 1e3 : 1e6), unit: m[2] } : { value, unit };
}

/** Round tick values (1, 2, 5 times a power of ten) that fall inside a positive range, for a ratio scale. */
export function ratioTicks(min: number, max: number): number[] {
  if (!(min > 0) || !(max > min)) return [];
  const out: number[] = [];
  for (let power = Math.floor(Math.log10(min)); power <= Math.ceil(Math.log10(max)); power++) {
    for (const step of [1, 2, 5]) {
      const tick = step * 10 ** power;
      if (tick >= min && tick <= max) out.push(tick);
    }
  }
  return out;
}
