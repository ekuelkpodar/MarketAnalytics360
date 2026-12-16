"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { UsRegimeReport } from "../../lib/server/research";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import { fmt, REGIME_COLORS, RegimeChip, regimeLabel, ResearchNav, signed, Sources, useJson } from "./common";

const ROWS: { key: "quadrant" | "monetary" | "credit" | "volatility" | "secular"; label: string }[] = [
  { key: "secular", label: "Secular (10-year)" },
  { key: "quadrant", label: "Growth-inflation" },
  { key: "monetary", label: "Monetary" },
  { key: "credit", label: "Credit" },
  { key: "volatility", label: "Volatility" }
];

const ERA_COLORS: Record<string, string> = { "1929-1946": "#257de0", "1947-1963": "#2a9d8f", "1964-1983": "#e9a03b", "1984-2007": "#2a9d8f", "2008-2019": "#2a9d8f", "2020-now": "#cbd5e1" };

export default function RegimeHistoryView() {
  const us = useJson<UsRegimeReport>("/api/regimes");
  const [from, setFrom] = useState("1926");
  const [to, setTo] = useState("2026");
  const [picked, setPicked] = useState<string | null>(null);
  const data = us.state === "done" && us.data.status === "ok" ? us.data : null;
  const hist = useMemo(() => (data ? data.history.filter((h) => h.month >= `${from}-01` && h.month <= `${to}-12`) : []), [data, from, to]);
  const hmm = useMemo(() => {
    if (!data?.hmm) return [];
    const start = data.history.length - data.hmm.turbulent.length;
    return data.history.map((h, i) => ({ month: h.month, p: i >= start ? data.hmm!.turbulent[i - start] : null })).filter((x) => x.month >= `${from}-01` && x.month <= `${to}-12` && x.p !== null).map((x) => ({ month: x.month, p: (x.p as number) * 100 }));
  }, [data, from, to]);
  const years = Array.from({ length: 2026 - 1920 + 1 }, (_, i) => String(1920 + i));
  const period = picked && data ? data.periods.find((p) => p.id === picked) : null;
  const width = (m1: string, m2: string) => hist.filter((h) => h.month >= m1 && h.month <= m2).length / Math.max(hist.length, 1);

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="regime-history-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360 · Regime intelligence</div>
          <h1 className="text-2xl font-semibold text-slate-900">U.S. regime history since 1920</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Monthly rule-based calls on today&apos;s published data, beside Artemis Capital Management&apos;s published secular periods and dated historical events. The rules use only data before each month for their bands and percentiles; the event dates are chosen with hindsight.
          </p>
        </div>
        <ResearchNav current="/regimes/history" />
      </header>
      {us.state === "loading" && <div className="text-sm text-slate-500">Loading…</div>}
      {(us.state === "failed" || (us.state === "done" && !data)) && <EmptyState title="No regime history on file">Run <code>m360 ingest history</code>.</EmptyState>}
      {data && (
        <>
          <section className="card space-y-3 p-4" data-testid="regime-timeline">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="text-xs text-slate-600">From <select value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-slate-300 px-1 py-0.5">{years.map((y) => <option key={y}>{y}</option>)}</select></label>
              <label className="text-xs text-slate-600">to <select value={to} onChange={(e) => setTo(e.target.value)} className="rounded border border-slate-300 px-1 py-0.5">{years.map((y) => <option key={y}>{y}</option>)}</select></label>
              <InfoStateBadge state="derived" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-600">Artemis published periods (research labels)</div>
              <div className="flex h-6 w-full overflow-hidden rounded border border-slate-200" data-testid="era-strip">
                {data.eras.map((e) => {
                  const w = width(e.start, e.end ?? "9999-12");
                  return w > 0 ? <button key={e.id} type="button" onClick={() => setPicked(e.id)} title={`${e.id}: ${e.label} (${e.source})`} style={{ flex: w, background: ERA_COLORS[e.id] ?? "#e5e7eb" }} className="truncate px-1 text-left text-[10px] font-semibold text-white">{e.id}</button> : null;
                })}
              </div>
            </div>
            {ROWS.map((r) => (
              <div key={r.key}>
                <div className="text-[11px] font-semibold text-slate-600">{r.label}</div>
                <div className="flex h-5 w-full overflow-hidden rounded" role="img" aria-label={`${r.label} calls by month`}>
                  {hist.map((h) => <div key={h.month} title={`${h.month}: ${regimeLabel(h[r.key])}`} style={{ flex: 1, background: REGIME_COLORS[h[r.key]] ?? "#e5e7eb" }} />)}
                </div>
              </div>
            ))}
            <div className="flex justify-between text-[11px] text-slate-500"><span>{hist[0]?.month}</span><span>{hist[hist.length - 1]?.month}</span></div>
            <div className="flex flex-wrap gap-1">{["goldilocks", "reflation", "stagflation", "disinflationary_slowdown", "secular_expansion", "hawk_inflationary", "hawk_deflationary", "neutral", "unknown"].map((id) => <RegimeChip key={id} id={id} />)}</div>
            <p className="text-[11px] text-slate-500">Monetary, credit and volatility colors: red = tightening, contraction or high volatility; green = easing, expansion or low volatility. Gray = no clear signal; light gray = unknown (missing data or too little history).</p>
          </section>

          {hmm.length > 0 && (
            <section className="card p-4" data-testid="hmm-history">
              <div className="flex flex-wrap items-center gap-2"><h2 className="section-title">Statistical cross-check: weight on the turbulent state</h2><InfoStateBadge state="estimated" /></div>
              <p className="text-[11px] text-slate-500">{data.hmm?.note}</p>
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={hmm}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="month" tick={{ fontSize: 10 }} minTickGap={40} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
                  <Tooltip formatter={(v: number) => `${v.toFixed(0)}%`} />
                  <Line dataKey="p" stroke="#d1495b" dot={false} strokeWidth={1.2} isAnimationActive={false} name="Turbulent state" />
                </LineChart>
              </ResponsiveContainer>
            </section>
          )}

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="card p-4" data-testid="history-events">
              <h2 className="section-title">Eras and events</h2>
              <ul className="mt-2 space-y-1 text-xs">
                {[...data.eras.map((e) => ({ id: e.id, name: `${e.id}: ${e.label}`, start: e.start, end: e.end, tag: e.source === "Artemis" ? "Artemis period" : "Our extension" })),
                  ...data.events.map((e) => ({ id: e.id, name: e.name, start: e.start, end: e.end, tag: e.geography.join(", ") }))].map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => setPicked(e.id)} className={`w-full rounded px-2 py-1 text-left hover:bg-slate-50 ${picked === e.id ? "bg-slate-100" : ""}`} data-period={e.id}>
                      <span className="font-medium text-slate-800">{e.name}</span> <span className="text-slate-500">{e.start} to {e.end ?? "ongoing"} · {e.tag}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="card p-4" data-testid="period-detail">
              {!period && <div className="text-sm text-slate-500">Pick an era or event to see how U.S. assets and industries did.</div>}
              {period && (() => {
                const ev = data.events.find((e) => e.id === period.id);
                const era = data.eras.find((e) => e.id === period.id);
                return (
                  <div className="space-y-2 text-xs">
                    <h2 className="text-sm font-semibold text-slate-900">{ev?.name ?? `${era?.id}: ${era?.label}`}</h2>
                    <div className="text-slate-600">{ev?.conditions ?? era?.note}</div>
                    {ev && <div className="flex flex-wrap gap-1">{ev.regimes.map((r) => <RegimeChip key={r} id={r} />)}</div>}
                    <table className="w-full">
                      <thead className="text-slate-500"><tr><th className="text-left">Asset (U.S.)</th><th className="text-right">Nominal % a year</th><th className="text-right">Real</th><th className="text-left pl-2">Kind</th></tr></thead>
                      <tbody>{period.assets.map((a) => <tr key={a.sleeve} className="border-t border-slate-100"><td className="py-0.5">{a.label}</td><td className="text-right tabular-nums">{fmt(a.nominal)}</td><td className="text-right tabular-nums">{fmt(a.real)}</td><td className="pl-2 text-slate-500">{a.nominal === null ? "no data" : a.provenance}</td></tr>)}</tbody>
                    </table>
                    {period.bestIndustries.length > 0 && (
                      <div>
                        <span className="font-semibold">Industry portfolios versus the market:</span> best {period.bestIndustries.map((b) => `${b.portfolio} ${signed(b.relative)}`).join(", ")}; worst {period.worstIndustries.map((b) => `${b.portfolio} ${signed(b.relative)}`).join(", ")} (points a year).
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500">{period.note}</p>
                    {ev && <p className="text-[11px] text-slate-500">References: {ev.references.join("; ")}. {ev.limitations}</p>}
                  </div>
                );
              })()}
            </div>
          </section>
        </>
      )}
      <Sources datasets={data?.datasets ?? []} />
    </main>
  );
}
