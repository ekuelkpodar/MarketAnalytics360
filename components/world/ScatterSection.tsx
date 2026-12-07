"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import {
  correlation, CountryGroup, ratioTicks, formatIndicator, formatWorldPeriod, Indicator, INDICATOR_CATEGORIES, INDICATORS, pairCountries, ScatterPoint, SERIES_COLORS, WorldOverview
} from "../../lib/world";
import { EmptyState, InfoStateBadge } from "../common/InfoState";

type Load<T> = { state: "loading" } | { state: "failed" } | { state: "done"; data: T };

const canLog = (points: ScatterPoint[], key: "x" | "y") => points.length > 0 && points.every((p) => p[key] > 0);
const wideRange = (points: ScatterPoint[], key: "x" | "y") => {
  const v = points.map((p) => p[key]);
  return Math.max(...v) / Math.min(...v) > 50;
};

/** Two indicators against each other, one dot per country. An association shown here is not evidence that one causes the other. */
export default function ScatterSection({
  x, y, xLoad, yLoad, group, compare, selected, onY, onSelect
}: {
  x: Indicator; y: Indicator; xLoad: Load<WorldOverview>; yLoad: Load<WorldOverview>; group: CountryGroup | null;
  compare: string[]; selected: string | null; onY: (id: string) => void; onSelect: (iso3: string) => void;
}) {
  const [showTable, setShowTable] = useState(false);
  const [linear, setLinear] = useState(false);
  const points = useMemo(() => {
    if (xLoad.state !== "done" || yLoad.state !== "done") return [];
    const all = pairCountries(xLoad.data.countries, yLoad.data.countries);
    return group ? all.filter((p) => group.members.includes(p.iso3)) : all;
  }, [xLoad, yLoad, group]);
  const logX = !linear && canLog(points, "x") && wideRange(points, "x");
  const logY = !linear && canLog(points, "y") && wideRange(points, "y");
  const r = useMemo(
    () => correlation(points.map((p) => ({ x: logX ? Math.log(p.x) : p.x, y: logY ? Math.log(p.y) : p.y }))),
    [points, logX, logY]
  );
  const ticks = (key: "x" | "y") => {
    const t = ratioTicks(Math.min(...points.map((p) => p[key])), Math.max(...points.map((p) => p[key])));
    return t.length >= 3 ? t : undefined;
  };
  const marked = [...new Set([...(selected ? [selected] : []), ...compare])];
  const rest = points.filter((p) => !marked.includes(p.iso3));
  const fx = (v: number) => formatIndicator(x.format, v);
  const fy = (v: number) => formatIndicator(y.format, v);
  const loading = xLoad.state === "loading" || yLoad.state === "loading";
  const same = x.id === y.id;

  return (
    <section className="card p-4" data-testid="scatter-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="section-title">Two indicators together</h2>
            <InfoStateBadge state="derived" />
          </div>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            Each dot is one economy: the indicator chosen at the top runs across, the second indicator runs up. Each value is the country&apos;s latest, so the two can be for
            different periods. A pattern here shows that two things go together, not that one causes the other.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="font-medium text-slate-600">
            Second indicator
            <select data-testid="scatter-y" className="mt-1 block w-64 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900" value={y.id} onChange={(e) => onY(e.target.value)}>
              {INDICATOR_CATEGORIES.map((category) => (
                <optgroup key={category} label={category}>
                  {INDICATORS.filter((i) => i.category === category).map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <button type="button" aria-pressed={showTable} onClick={() => setShowTable((s) => !s)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
            {showTable ? "Show chart" : "Show table"}
          </button>
        </div>
      </div>

      {loading && <div className="mt-4 text-xs text-slate-500">Loading…</div>}
      {!loading && same && <div className="mt-4"><EmptyState title="Pick a different second indicator">Both axes are the same indicator.</EmptyState></div>}
      {!loading && !same && points.length === 0 && (
        <div className="mt-4"><EmptyState title="No economy has both values">Nothing is drawn rather than guessing either one.</EmptyState></div>
      )}
      {!loading && !same && points.length > 0 && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700" data-testid="scatter-summary">
            <span>{points.length} economies have both values{group ? ` in ${group.name}` : ""}.</span>
            {r != null ? (
              <span>
                Correlation {r >= 0 ? "+" : "−"}{Math.abs(r).toFixed(2)}{logX || logY ? " (on the scales shown)" : ""}:{" "}
                {Math.abs(r) < 0.3 ? "little or no straight-line relationship" : `${Math.abs(r) < 0.6 ? "a moderate" : "a strong"} tendency to ${r > 0 ? "rise together" : "move in opposite directions"}`}.
              </span>
            ) : (
              <span className="text-slate-500">Too few economies to calculate a correlation.</span>
            )}
            {(canLog(points, "x") && wideRange(points, "x")) || (canLog(points, "y") && wideRange(points, "y")) ? (
              <label className="inline-flex items-center gap-1 text-slate-600">
                <input type="checkbox" checked={linear} onChange={(e) => setLinear(e.target.checked)} /> Plain scale (default spaces values by ratio because they span a wide range)
              </label>
            ) : null}
          </div>
          {!showTable ? (
            <div className="mt-2" data-testid="scatter-chart">
              <div className="text-[11px] font-medium text-slate-600">{y.label} ({y.unit}){logY ? ", ratio scale" : ""}</div>
              <ResponsiveContainer width="100%" height={380}>
                <ScatterChart margin={{ top: 8, right: 24, bottom: 28, left: 8 }}>
                  <CartesianGrid stroke="#e2e8f0" />
                  <XAxis type="number" dataKey="x" name={x.short} scale={logX ? "log" : "linear"} domain={["auto", "auto"]} ticks={logX ? ticks("x") : undefined} tickCount={8} tickFormatter={fx} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#cbd5e1" }}
                    label={{ value: `${x.label} (${x.unit})${logX ? ", ratio scale" : ""}`, position: "insideBottom", offset: -16, fontSize: 11, fill: "#475569" }} />
                  <YAxis type="number" dataKey="y" name={y.short} scale={logY ? "log" : "linear"} domain={["auto", "auto"]} ticks={logY ? ticks("y") : undefined} tickFormatter={fy} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} width={72}
                    />
                  <ZAxis range={[40, 40]} />
                  <Tooltip
                    cursor={{ strokeDasharray: "3 3" }}
                    content={({ active, payload }) => {
                      const p = active ? (payload?.[0]?.payload as ScatterPoint | undefined) : undefined;
                      if (!p) return null;
                      return (
                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
                          <div className="font-semibold text-slate-900">{p.name}</div>
                          <div className="text-slate-700">{x.short}: {fx(p.x)} ({formatWorldPeriod(p.xPeriod, xLoad.state === "done" ? xLoad.data.countries[0]?.frequency ?? "annual" : "annual")})</div>
                          <div className="text-slate-700">{y.short}: {fy(p.y)} ({formatWorldPeriod(p.yPeriod, yLoad.state === "done" ? yLoad.data.countries[0]?.frequency ?? "annual" : "annual")})</div>
                        </div>
                      );
                    }}
                  />
                  <Scatter data={rest} fill="#257de0" fillOpacity={0.45} stroke="#ffffff" strokeWidth={0.5} isAnimationActive={false} onClick={(p) => onSelect((p as unknown as ScatterPoint).iso3)} cursor="pointer" />
                  {marked.map((iso3, i) => {
                    const p = points.find((q) => q.iso3 === iso3);
                    return p ? (
                      <Scatter key={iso3} data={[p]} fill={SERIES_COLORS[i % SERIES_COLORS.length]} stroke="#0f172a" strokeWidth={1} isAnimationActive={false} shape="circle"
                        label={{ dataKey: "iso3", position: "top", fontSize: 11, fill: "#0f172a" }} onClick={() => onSelect(iso3)} cursor="pointer" />
                    ) : null;
                  })}
                </ScatterChart>
              </ResponsiveContainer>
              <div className="text-[11px] text-slate-500">Labeled dots are the selected country and the countries in the comparison. Select a dot to open that country.</div>
            </div>
          ) : (
            <div className="mt-2 max-h-[380px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs" data-testid="scatter-table">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr><th className="px-3 py-2">Country</th><th className="px-3 py-2 text-right">{x.short}</th><th className="px-3 py-2 text-right">{y.short}</th></tr>
                </thead>
                <tbody>
                  {[...points].sort((a, b) => b.x - a.x).map((p) => (
                    <tr key={p.iso3} className="border-t border-slate-100">
                      <td className="px-3 py-1.5"><button type="button" className="font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => onSelect(p.iso3)}>{p.name}</button></td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fx(p.x)}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fy(p.y)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
