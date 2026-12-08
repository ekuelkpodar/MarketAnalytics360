import { PressureCheck, pressureChecks } from "./insights";
import { DatasetInfo } from "./observedTypes";
import { Country, CountrySeries, WorldStatus } from "./world";

// The pressure checks for every economy side by side. The same rules of thumb as on the country
// panel, applied mechanically; this is a way to scan for countries worth a closer look, not a rating.

export const RISK_INDICATORS = [
  "reserves_months", "short_term_debt_reserves", "current_account_gdp", "cpi_inflation", "inflation",
  "weo_fiscal_balance_gdp", "weo_gov_debt_gdp", "debt_service_ratio", "private_credit_gdp"
];

/** An economy needs at least this many checks that could be made to be listed. */
export const MIN_CHECKS = 3;

export interface RiskRow {
  iso3: string;
  name: string;
  region: string | null;
  incomeGroup: string | null;
  checks: PressureCheck[];
  crossed: number;
  made: number;
  /** Lines crossed using only figures for periods at least a year older than each series' latest; null when too few checks could be made then. */
  crossedBefore: number | null;
}

export interface RiskMap {
  status: WorldStatus;
  columns: { id: string; label: string; rule: string }[];
  rows: RiskRow[];
  datasets: DatasetInfo[];
}

const count = (checks: PressureCheck[]) => ({ crossed: checks.filter((c) => c.triggered).length, made: checks.filter((c) => c.triggered !== null).length });

/** Drop each series' final twelve months, so the checks can be re-run as they stood a year before the latest figure. */
export function yearEarlier(series: CountrySeries[]): CountrySeries[] {
  return series.map((s) => {
    const published = s.points.filter((p) => !p.forecast);
    const last = published[published.length - 1];
    if (!last) return s;
    const d = new Date(`${last.period}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    const cutoff = d.toISOString().slice(0, 10);
    return { ...s, points: published.filter((p) => p.period <= cutoff) };
  });
}

export function riskRow(country: Country, series: CountrySeries[], year: number = new Date().getUTCFullYear()): RiskRow | null {
  const checks = pressureChecks(series, country.incomeGroup, year);
  const now = count(checks);
  if (now.made < MIN_CHECKS) return null;
  const before = count(pressureChecks(yearEarlier(series), country.incomeGroup, year - 1));
  return {
    iso3: country.iso3, name: country.name, region: country.region, incomeGroup: country.incomeGroup, checks,
    crossed: now.crossed, made: now.made, crossedBefore: before.made >= MIN_CHECKS ? before.crossed : null
  };
}

/** Most lines crossed first; ties by the share of checks crossed, then by name. */
export function sortRisk(rows: RiskRow[]): RiskRow[] {
  return [...rows].sort((a, b) => b.crossed - a.crossed || b.crossed / b.made - a.crossed / a.made || a.name.localeCompare(b.name));
}

const cell = (v: string | number | null) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function riskToCsv(map: RiskMap): string {
  const head = ["iso3", "economy", "region", "income_group", "lines_crossed", "checks_made", "lines_crossed_a_year_earlier", ...map.columns.flatMap((c) => [`${c.id}_value`, `${c.id}_period`, `${c.id}_result`])];
  const rows = map.rows.map((r) => [
    r.iso3, r.name, r.region, r.incomeGroup, r.crossed, r.made, r.crossedBefore,
    ...map.columns.flatMap((c) => {
      const k = r.checks.find((x) => x.id === c.id);
      return [k?.value ?? null, k?.period ?? null, !k || k.triggered === null ? (k?.skipped ? "not applied" : "not checked") : k.triggered ? "crossed" : "within"];
    })
  ]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
