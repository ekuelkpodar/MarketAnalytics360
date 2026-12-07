import catalog from "../data/registry/global_indicators.json";
import { DatasetInfo } from "./observedTypes";

export type IndicatorFormat = "percent" | "usd" | "number" | "rate" | "price";
export type IndicatorState = "observed" | "estimated" | "forecast";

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
  kind: "policy_rate" | "commodity" | "revision" | "refresh";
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
