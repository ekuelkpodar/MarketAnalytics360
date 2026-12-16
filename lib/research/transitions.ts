/**
 * Level 4: regime spells, durations and month-to-month transition frequencies from a classified
 * history. Transition probabilities are empirical frequencies, reported with counts so their
 * precision can be judged; with few spells they are shown but flagged.
 */
import { median } from "./stats";

export type Spell = { regime: string; start: string; end: string; months: number };

export function spells(months: string[], calls: string[]): Spell[] {
  const out: Spell[] = [];
  for (let i = 0; i < calls.length; i++) {
    const last = out[out.length - 1];
    if (last && last.regime === calls[i]) {
      last.end = months[i];
      last.months++;
    } else out.push({ regime: calls[i], start: months[i], end: months[i], months: 1 });
  }
  return out;
}

export type DurationStats = { regime: string; spells: number; medianMonths: number; meanMonths: number; longestMonths: number; shareOfMonths: number };

export type TransitionTable = {
  states: string[];
  /** counts[i][j]: months in state i followed by state j. */
  counts: number[][];
  /** probabilities[i][j] = counts[i][j] / row total; null when the row has no months. */
  probabilities: (number | null)[][];
  durations: DurationStats[];
  /** Spells shorter than this many are flagged as too few to rely on. */
  minSpells: number;
  note: string;
};

export function transitionTable(months: string[], calls: string[], states?: string[], minSpells = 5): TransitionTable {
  const known = calls.map((c, i) => [c, months[i]] as const).filter(([c]) => c !== "unknown");
  const st = states ?? [...new Set(known.map(([c]) => c))].sort();
  const ix = new Map(st.map((s, i) => [s, i]));
  const counts = st.map(() => st.map(() => 0));
  for (let i = 1; i < calls.length; i++) {
    const a = ix.get(calls[i - 1]);
    const b = ix.get(calls[i]);
    if (a !== undefined && b !== undefined) counts[a][b]++;
  }
  const probabilities = counts.map((r) => {
    const t = r.reduce((x, y) => x + y, 0);
    return r.map((c) => (t ? c / t : null));
  });
  const sp = spells(months, calls).filter((s) => s.regime !== "unknown");
  const total = known.length;
  const durations = st.map((s) => {
    const d = sp.filter((x) => x.regime === s).map((x) => x.months);
    return {
      regime: s, spells: d.length, medianMonths: d.length ? median(d) : NaN, meanMonths: d.length ? d.reduce((a, b) => a + b, 0) / d.length : NaN,
      longestMonths: d.length ? Math.max(...d) : 0, shareOfMonths: total ? known.filter(([c]) => c === s).length / total : NaN
    };
  });
  return {
    states: st, counts, probabilities, durations, minSpells,
    note: "Frequencies of month-to-month moves in the classified history. They describe the past under these rules; they are not calibrated forecasts. Months classified as unknown are left out."
  };
}

/** Expected remaining months implied by a constant monthly stay probability (geometric). */
export function expectedPersistence(stay: number | null): number | null {
  return stay === null || stay >= 1 ? null : 1 / (1 - stay);
}
