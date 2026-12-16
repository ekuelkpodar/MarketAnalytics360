/**
 * Monthly time series aligned on one calendar. Months are 'YYYY-MM'. Missing values are null and
 * are never filled: every transformation propagates null.
 */
export type Values = (number | null)[];
export type Panel = { months: string[]; series: Record<string, Values> };

export const monthOf = (isoDate: string) => isoDate.slice(0, 7);

export function addMonths(month: string, k: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export function monthRange(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = first; m <= last; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Build a panel from point lists. The calendar runs from the earliest to the latest month seen. */
export function buildPanel(input: Record<string, { month: string; value: number }[]>): Panel {
  const all = Object.values(input).flat().map((p) => p.month);
  if (!all.length) return { months: [], series: {} };
  const months = monthRange(all.reduce((a, b) => (a < b ? a : b)), all.reduce((a, b) => (a > b ? a : b)));
  const index = new Map(months.map((m, i) => [m, i]));
  const series: Record<string, Values> = {};
  for (const [key, points] of Object.entries(input)) {
    const v: Values = months.map(() => null);
    for (const p of points) v[index.get(p.month)!] = p.value;
    series[key] = v;
  }
  return { months, series };
}

export const empty = (n: number): Values => Array.from({ length: n }, () => null);

/** Percent change over k periods of a level series. */
export function pctChange(v: Values, k: number): Values {
  return v.map((x, i) => (i >= k && x !== null && v[i - k] !== null && v[i - k] !== 0 ? (x / (v[i - k] as number) - 1) * 100 : null));
}

export function diff(v: Values, k: number): Values {
  return v.map((x, i) => (i >= k && x !== null && v[i - k] !== null ? x - (v[i - k] as number) : null));
}

/** Value known `k` months later: shifts a series forward to model publication delay. */
export function lag(v: Values, k: number): Values {
  return v.map((_, i) => (i >= k ? v[i - k] : null));
}

export function combine(a: Values, b: Values, f: (x: number, y: number) => number): Values {
  return a.map((x, i) => (x !== null && b[i] !== null ? f(x, b[i] as number) : null));
}

/** Carry the last value forward up to `limit` months (used only to place quarterly data on a monthly calendar). */
export function carryForward(v: Values, limit: number): Values {
  let last: number | null = null;
  let age = 0;
  return v.map((x) => {
    if (x !== null) {
      last = x;
      age = 0;
      return x;
    }
    age++;
    return last !== null && age <= limit ? last : null;
  });
}

/** Growth of $1 from monthly percent returns; null breaks the chain (the index restarts at the next value). */
export function wealthIndex(returnsPct: Values): Values {
  let w: number | null = null;
  return returnsPct.map((r) => {
    if (r === null) {
      w = null;
      return null;
    }
    w = (w ?? 1) * (1 + r / 100);
    return w;
  });
}

/** Annualized standard deviation of the trailing `n` monthly percent returns. */
export function rollingVol(returnsPct: Values, n: number): Values {
  return returnsPct.map((_, i) => {
    if (i < n - 1) return null;
    const w = returnsPct.slice(i - n + 1, i + 1);
    if (w.some((x) => x === null)) return null;
    const xs = w as number[];
    const m = xs.reduce((a, b) => a + b, 0) / n;
    return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)) * Math.sqrt(12);
  });
}

export function lastIndex(v: Values): number {
  for (let i = v.length - 1; i >= 0; i--) if (v[i] !== null) return i;
  return -1;
}
