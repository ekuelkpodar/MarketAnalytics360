import { ObservedPoint, ObservedSeries } from "./observedTypes";

export const MEASURE_LABELS: Record<ObservedSeries["measure"], string> = {
  employment: "Employment",
  establishments: "Establishments",
  avg_weekly_wage: "Average weekly wage"
};

export function formatValue(measure: ObservedSeries["measure"], value: number): string {
  if (measure === "avg_weekly_wage") return `$${value.toLocaleString("en-US")}`;
  return value.toLocaleString("en-US");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatPeriod(period: string, frequency: ObservedSeries["frequency"]): string {
  const [y, m] = period.split("-").map(Number);
  if (frequency === "quarterly") return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
  if (frequency === "annual") return String(y);
  return `${MONTHS[m - 1]} ${y}`;
}

/**
 * Change against the same period one year earlier, in percent. Returns null when that period
 * is not on file or was zero. This is a calculation on observed values, so it is "derived".
 */
export function yearOverYear(points: ObservedPoint[]): number | null {
  const last = points[points.length - 1];
  if (!last) return null;
  const [y, rest] = [Number(last.period.slice(0, 4)), last.period.slice(4)];
  const prior = points.find((p) => p.period === `${y - 1}${rest}`);
  if (!prior || prior.value === 0) return null;
  return ((last.value - prior.value) / prior.value) * 100;
}
