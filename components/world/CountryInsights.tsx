"use client";

import Link from "next/link";
import { ANALOGUE_NOTE, Analogues, Nowcast, NOWCAST_METHOD, PRESSURE_NOTE, PressureCheck, ProjectionRow } from "../../lib/insights";
import { formatIndicator, formatWorldPeriod, indicatorById } from "../../lib/world";
import { InfoStateBadge } from "../common/InfoState";
import type { CountryRegime } from "../../lib/server/research";
import { REGIME_COLORS, RegimeChip, regimeLabel, useJson } from "../research/common";

const pct = (v: number, digits = 1) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}%`;
const points = (v: number) => `${v.toFixed(2)} points`;

/** A growth estimate for the quarter in progress, shown only where the method has a record of beating simple guesses. */
export function NowcastPanel({ nowcast, name }: { nowcast: Nowcast | null; name: string }) {
  if (!nowcast || nowcast.status === "too_short" || !nowcast.track) return null;
  const t = nowcast.track;
  const quarter = nowcast.quarter ? formatWorldPeriod(nowcast.quarter, "quarterly") : null;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-3" data-testid="country-nowcast">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Growth in the quarter in progress</span>
        <InfoStateBadge state="estimated" />
      </div>
      {nowcast.status === "estimate" && nowcast.estimate != null ? (
        <p className="mt-1 text-sm text-slate-800">
          <span className="font-semibold">About {pct(nowcast.estimate)} on the previous quarter in {quarter}</span>, estimated here from industrial production
          ({nowcast.months} of 3 months published). This is this application&apos;s estimate, not an official figure
          {nowcast.months < 3 ? ", and with the quarter incomplete it is less reliable than the record below suggests" : ""}.
        </p>
      ) : nowcast.status === "not_better" ? (
        <p className="mt-1 text-sm text-slate-700">
          No estimate is shown for {name}: over {t.tested} past quarters this method did no better than assuming growth repeats or returns to its average.
        </p>
      ) : (
        <p className="mt-1 text-sm text-slate-700">No estimate right now: GDP has been published for every quarter that has industrial production figures.</p>
      )}
      <p className="mt-1 text-xs text-slate-600" data-testid="nowcast-track">
        Record over {t.tested} past quarters: typical miss {points(t.error)} with this method, {points(t.errorNoChange)} assuming the same as the quarter before,
        {" "}{points(t.errorAverage)} assuming the long-run average.
      </p>
      <details className="mt-1 text-xs text-slate-600">
        <summary className="cursor-pointer text-slate-500">How this is worked out</summary>
        <p className="mt-1">{NOWCAST_METHOD}</p>
      </details>
    </div>
  );
}

/** Rule-of-thumb checks on the latest figures. Every check is listed, whether or not its line is crossed. */
export function PressurePanel({ checks, onIndicator }: { checks: PressureCheck[]; onIndicator: (id: string) => void }) {
  if (checks.length === 0 || checks.every((c) => c.triggered === null)) return null;
  const crossed = checks.filter((c) => c.triggered).length;
  const made = checks.filter((c) => c.triggered !== null).length;
  return (
    <div className="mt-4" data-testid="country-pressure">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">Pressure points: {crossed} of {made} lines crossed</h3>
        <InfoStateBadge state="derived" />
      </div>
      <p className="mt-1 text-xs text-slate-600">{PRESSURE_NOTE} <Link href="/risk" className="font-medium text-blue-700 underline underline-offset-2">Compare with every other economy</Link>.</p>
      <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Check</th><th className="px-3 py-2">The line</th><th className="px-3 py-2 text-right">Latest figure</th><th className="px-3 py-2">Result</th></tr></thead>
          <tbody>
            {checks.map((c) => {
              const ind = indicatorById(c.indicator);
              return (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="px-3 py-1.5"><button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => onIndicator(c.indicator)}>{c.label}</button></td>
                  <td className="px-3 py-1.5 text-slate-700">{c.rule}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {c.value == null || !ind ? <span className="text-slate-500">not on file</span> : (
                      <>{c.id === "credit_boom" ? `${c.value > 0 ? "+" : "−"}${Math.abs(c.value).toFixed(1)} points` : ind.format === "number" ? `${c.value.toFixed(1)} ${ind.unit}` : formatIndicator(ind.format, c.value)} <span className="text-slate-500">{c.period && c.frequency ? formatWorldPeriod(c.period, c.frequency) : ""}</span></>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {c.triggered === null ? <span className="text-slate-500">{c.skipped ?? "Not checked"}</span> : c.triggered
                      ? <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">▲ Line crossed</span>
                      : <span className="text-slate-600">Within the line</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The IMF's and the OECD's projections for the same years. */
export function ProjectionsPanel({ rows }: { rows: ProjectionRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mt-4" data-testid="country-projections">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">Two forecasters, same years</h3>
        <InfoStateBadge state="forecast" />
      </div>
      <p className="mt-1 text-xs text-slate-600">Where the IMF and the OECD disagree, the gap is a rough guide to how uncertain the outlook is. Their publication dates and definitions differ slightly.</p>
      <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Measure</th><th className="px-3 py-2">Year</th><th className="px-3 py-2 text-right">IMF</th><th className="px-3 py-2 text-right">OECD</th><th className="px-3 py-2 text-right">Difference</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.measure}-${r.year}`} className="border-t border-slate-100">
                <td className="px-3 py-1.5 font-medium text-slate-900">{r.label}</td>
                <td className="px-3 py-1.5 text-slate-700">{r.year}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.imf == null ? "none" : pct(r.imf)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.oecd == null ? "none" : pct(r.oecd)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-slate-700">{r.imf == null || r.oecd == null ? "" : `${Math.abs(r.imf - r.oecd).toFixed(1)} points`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Earlier years in the country's own record that looked like the latest one, and what came next. */
export function AnaloguesPanel({ data, name }: { data: Analogues | null; name: string }) {
  if (!data || data.matches.length === 0) return null;
  return (
    <div className="mt-4" data-testid="country-analogues">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">When {name} last looked like this</h3>
        <InfoStateBadge state="derived" />
      </div>
      <p className="mt-1 text-xs text-slate-600">
        In {data.year}: growth {pct(data.growth)}, inflation {pct(data.inflation)}. {ANALOGUE_NOTE}
      </p>
      <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Similar year</th><th className="px-3 py-2 text-right">Growth</th><th className="px-3 py-2 text-right">Inflation</th><th className="px-3 py-2 text-right">Growth the year after</th><th className="px-3 py-2 text-right">Inflation the year after</th></tr></thead>
          <tbody>
            {data.matches.map((m) => (
              <tr key={m.year} className="border-t border-slate-100">
                <td className="px-3 py-1.5 font-medium text-slate-900">{m.year}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{pct(m.growth)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{pct(m.inflation)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{pct(m.nextGrowth)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{pct(m.nextInflation)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type CountryRegimeResponse = { model: string; countries: CountryRegime[] };

/** Current growth-inflation, monetary, credit and stress regime for one economy, from the regime engine. */
export function RegimePanel({ iso3, name }: { iso3: string; name: string }) {
  const r = useJson<CountryRegimeResponse>(`/api/regimes/countries?country=${iso3}`);
  const c = r.state === "done" ? r.data.countries?.[0] : undefined;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-3" data-testid="country-regime">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><h3 className="text-sm font-semibold text-slate-900">Economic regime</h3><InfoStateBadge state="derived" /></div>
        <Link href={"/regimes" as never} className="text-xs text-slate-600 underline">All economies</Link>
      </div>
      {r.state === "loading" && <p className="mt-1 text-sm text-slate-500">Loading…</p>}
      {r.state !== "loading" && !c && <p className="mt-1 text-sm text-slate-600">Not classified: too few monthly inflation and activity series are on file for {name}.</p>}
      {c && (
        <div className="mt-1 space-y-1 text-sm text-slate-700">
          <div className="flex flex-wrap gap-1">
            <RegimeChip id={c.quadrant} confidence={c.quadrantConfidence} />
            <RegimeChip id={c.monetary} />
            <RegimeChip id={c.credit} />
            {c.volatility !== "unknown" && <RegimeChip id={c.volatility} />}
          </div>
          <p className="text-xs text-slate-600">
            As of {c.month ?? "n/a"}{c.stale ? " (stale: inputs older than six months)" : ""}. Inflation {c.inflation === null ? "n/a" : pct(c.inflation)}
            {c.policyRate !== null ? `, policy rate ${pct(c.policyRate, 2)}` : ""}{c.growthIndicator ? `; growth measured with ${c.growthIndicator}` : ""}.
            {c.missing.length > 0 && ` Missing: ${c.missing.join(", ")}.`}
          </p>
          {c.history.length > 0 && (
            <div className="flex h-3 w-full overflow-hidden rounded" role="img" aria-label="Growth-inflation regime, last five years">
              {c.history.slice(-60).map((h) => <div key={h.month} title={`${h.month}: ${regimeLabel(h.quadrant)}`} style={{ flex: 1, background: REGIME_COLORS[h.quadrant] ?? "#e5e7eb" }} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
