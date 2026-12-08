import { ObservedPoint, ObservedSeries } from "./observedTypes";

export const MEASURE_LABELS: Record<ObservedSeries["measure"], string> = {
  employment: "Employment",
  establishments: "Establishments",
  avg_weekly_wage: "Average weekly wage",
  employment_mid_march: "Employment (mid-March)",
  annual_payroll: "Annual payroll",
  value_added: "Value added"
};

/** Dollar amounts the publisher states in thousands or billions, mapped to the factor that turns them into dollars. */
const DOLLAR_SCALE: Partial<Record<ObservedSeries["measure"], number>> = { annual_payroll: 1e3, value_added: 1e9 };
export const isDollarAmount = (measure: ObservedSeries["measure"]) => measure in DOLLAR_SCALE;

/** Census publishes payroll in thousands of dollars and BEA value added in billions; both are shown in dollars, abbreviated. */
export function displayUnit(series: Pick<ObservedSeries, "measure" | "unit">): string {
  if (series.measure === "value_added") return "current USD, abbreviated";
  return series.measure === "annual_payroll" ? "USD, abbreviated" : series.unit;
}

const NOISE: Record<string, string> = { G: "under 2%", H: "2% to under 5%", J: "5% or more" };
/** Census changes each published value by a small random amount to protect businesses. */
export function noiseText(flag: string | null | undefined): string | null {
  return flag && NOISE[flag] ? `Census noise applied to this value: ${NOISE[flag]}` : null;
}

export function formatValue(measure: ObservedSeries["measure"], value: number): string {
  if (measure === "avg_weekly_wage") return `$${value.toLocaleString("en-US")}`;
  const scale = DOLLAR_SCALE[measure];
  if (scale) return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumSignificantDigits: 4 }).format(value * scale);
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
