"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PRESSURE_NOTE, PressureCheck } from "../lib/insights";
import { RiskMap, RiskRow } from "../lib/risk";
import { formatIndicator, formatWorldPeriod, indicatorById } from "../lib/world";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; data: RiskMap };

const figure = (c: PressureCheck) => {
  const ind = indicatorById(c.indicator);
  if (c.value == null || !ind) return "no figure on file";
  const value = c.id === "credit_boom" ? `${c.value > 0 ? "+" : "−"}${Math.abs(c.value).toFixed(1)} points` : ind.format === "number" ? `${c.value.toFixed(1)} ${ind.unit}` : formatIndicator(ind.format, c.value);
  return `${value}${c.period && c.frequency ? `, ${formatWorldPeriod(c.period, c.frequency)}` : ""}`;
};

function Cell({ check }: { check: PressureCheck | undefined }) {
  if (!check || check.triggered === null) {
    const why = check?.skipped ?? "No figure on file";
    return <td className="px-1 py-1 text-center text-slate-400" title={why}><span aria-label={why}>{check?.skipped ? (check.skipped.startsWith("Latest") ? "old" : "n/a") : "·"}</span></td>;
  }
  const text = `${check.triggered ? "Line crossed" : "Within the line"}: ${figure(check)}`;
  return (
    <td className="px-1 py-1 text-center" title={text}>
      <span aria-label={text} className={`inline-block w-full rounded px-1 py-0.5 text-[11px] font-semibold ${check.triggered ? "bg-amber-200 text-amber-900" : "bg-slate-100 text-slate-500"}`}>
        {check.triggered ? "▲" : "–"}
      </span>
    </td>
  );
}

const change = (r: RiskRow) => (r.crossedBefore == null ? null : r.crossed - r.crossedBefore);

export default function RiskView() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [region, setRegion] = useState("");
  const [income, setIncome] = useState("");
  const [only, setOnly] = useState<"" | "worse" | "better">("");
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/risk")
      .then(async (res) => {
        const data = (await res.json()) as RiskMap;
        if (!cancelled) setLoad(res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, []);

  const data = load.state === "done" ? load.data : null;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const regions = useMemo(() => [...new Set(rows.map((r) => r.region).filter((r): r is string => Boolean(r)))].sort(), [rows]);
  const incomes = useMemo(() => [...new Set(rows.map((r) => r.incomeGroup).filter((r): r is string => Boolean(r)))].sort(), [rows]);
  const shown = rows.filter((r) => {
    const d = change(r);
    return (!region || r.region === region) && (!income || r.incomeGroup === income) && (!only || (d != null && (only === "worse" ? d > 0 : d < 0)));
  });
  const detail = picked ? rows.find((r) => r.iso3 === picked) ?? null : null;
  const worse = rows.filter((r) => (change(r) ?? 0) > 0).length;
  const better = rows.filter((r) => (change(r) ?? 0) < 0).length;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="risk-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">Pressure points by country</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Eight rule-of-thumb checks for every economy with enough figures on file, side by side. Use it to find countries worth a closer look.
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm print:hidden">
          <Link href="/overview" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Global dashboard</Link>
          <Link href="/world" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">World view</Link>
          <Link href="/links" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Connections</Link>
          <a href="/api/risk?format=csv" data-testid="risk-csv" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Download CSV</a>
        </nav>
      </header>

      {load.state === "loading" && <div className="text-sm text-slate-500">Loading…</div>}
      {load.state === "failed" && <EmptyState title="The checks could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState>}
      {data?.status === "not_connected" && <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest global</code> (see README).</EmptyState>}
      {data?.status === "no_data" && <EmptyState title="No country data loaded yet">Run <code>m360 ingest global</code> (see README).</EmptyState>}

      {data?.status === "ok" && (
        <section className="card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="section-title">{shown.length} of {rows.length} economies</h2>
            <InfoStateBadge state="derived" />
          </div>
          <p className="mt-1 max-w-4xl text-xs text-slate-600" data-testid="risk-note">
            {PRESSURE_NOTE} An economy is listed when at least three checks could be made.{" "}
            <span data-testid="risk-trend">Against a year earlier, {worse} economies cross more lines and {better} cross fewer.</span>{" "}
            The comparison re-runs the checks without each series&apos; final twelve months.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3 text-xs print:hidden">
            <label className="font-medium text-slate-600">Region
              <select data-testid="risk-region" value={region} onChange={(e) => setRegion(e.target.value)} className="mt-1 block w-56 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
                <option value="">All regions</option>
                {regions.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="font-medium text-slate-600">Income group
              <select data-testid="risk-income" value={income} onChange={(e) => setIncome(e.target.value)} className="mt-1 block w-48 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
                <option value="">All income groups</option>
                {incomes.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="font-medium text-slate-600">Against a year earlier
              <select data-testid="risk-change" value={only} onChange={(e) => setOnly(e.target.value as "" | "worse" | "better")} className="mt-1 block w-48 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
                <option value="">Any</option>
                <option value="worse">Crossing more lines</option>
                <option value="better">Crossing fewer lines</option>
              </select>
            </label>
            <div className="flex items-center gap-3 pb-1.5 text-slate-600">
              <span><span className="inline-block rounded bg-amber-200 px-1.5 font-semibold text-amber-900">▲</span> line crossed</span>
              <span><span className="inline-block rounded bg-slate-100 px-1.5 font-semibold text-slate-500">–</span> within the line</span>
              <span><span className="text-slate-400">·</span> no figure</span>
              <span><span className="text-slate-400">n/a</span> not applied</span>
              <span><span className="text-slate-400">old</span> figure too old to judge</span>
            </div>
          </div>

          <div className="mt-3 max-h-[640px] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs" data-testid="risk-table">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2">Economy</th>
                  <th className="px-2 py-2 text-right">Lines crossed</th>
                  <th className="px-2 py-2 text-right">A year earlier</th>
                  {data.columns.map((c) => <th key={c.id} className="w-24 px-1 py-2 text-center align-bottom font-medium leading-tight" title={c.rule}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const d = change(r);
                  return (
                    <tr key={r.iso3} data-iso3={r.iso3} className={`border-t border-slate-100 ${picked === r.iso3 ? "bg-blue-50" : ""}`}>
                      <td className="px-3 py-1"><button type="button" onClick={() => setPicked(picked === r.iso3 ? null : r.iso3)} aria-expanded={picked === r.iso3} className="text-left font-medium text-slate-900 underline-offset-2 hover:underline">{r.name}</button></td>
                      <td className="px-2 py-1 text-right tabular-nums"><span className="font-semibold text-slate-900">{r.crossed}</span> <span className="text-slate-500">of {r.made}</span></td>
                      <td className="px-2 py-1 text-right tabular-nums text-slate-600">
                        {r.crossedBefore == null ? <span className="text-slate-400">not on file</span> : <>{r.crossedBefore}{d ? <span className="ml-1 font-medium text-slate-900">({d > 0 ? "+" : "−"}{Math.abs(d)})</span> : null}</>}
                      </td>
                      {data.columns.map((c) => <Cell key={c.id} check={r.checks.find((k) => k.id === c.id)} />)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {detail && (
            <div className="mt-3 rounded-lg border border-slate-200 p-3" data-testid="risk-detail">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{detail.name}: the figures behind each check</h3>
                <Link href={{ pathname: "/world", query: { country: detail.iso3 } }} className="text-xs font-medium text-blue-700 underline underline-offset-2">Open {detail.name} in the world view</Link>
              </div>
              <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                {detail.checks.map((c) => (
                  <li key={c.id} className="flex justify-between gap-3 border-b border-slate-100 py-1">
                    <span className="text-slate-700">{c.label}: <span className="text-slate-500">{c.rule}</span></span>
                    <span className="shrink-0 text-right tabular-nums text-slate-900">{c.skipped ? `${figure(c)} (${c.skipped.toLowerCase()})` : figure(c)}{c.triggered ? " ▲" : ""}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-3 text-[11px] text-slate-500" data-testid="risk-sources">
            Sources: {data.datasets.map((d, i) => <span key={d.id}>{i > 0 && "; "}<a className="underline" href={d.sourceUrl} target="_blank" rel="noreferrer">{d.attribution}</a>, {d.name}{d.lastSuccess ? ` (refreshed ${d.lastSuccess.slice(0, 10)})` : ""}</span>)}.
            Hover over a cell, or select an economy, for the figure used.
          </div>
        </section>
      )}
    </main>
  );
}
