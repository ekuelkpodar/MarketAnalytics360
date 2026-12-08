"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { API_ROUTES, DataCatalog } from "../lib/catalog";
import { formatWorldPeriod, INDICATOR_CATEGORIES, INDICATORS } from "../lib/world";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; data: DataCatalog };

export default function DataView() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [filter, setFilter] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/catalog")
      .then(async (res) => {
        const data = (await res.json()) as DataCatalog;
        if (!cancelled) setLoad(res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, []);
  const data = load.state === "done" ? load.data : null;
  const connected = data !== null && data.status !== "not_connected";
  const reach = useMemo(() => new Map((data?.indicators ?? []).map((i) => [i.indicator.id, i])), [data]);
  const datasets = useMemo(() => new Map((data?.datasets ?? []).map((d) => [d.id, d])), [data]);
  const total = INDICATORS.filter((i) => !i.derived).length;
  const coverage = (data?.coverage ?? []).filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase())).sort((a, b) => b.indicators - a.indicators || a.name.localeCompare(b.name));

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="data-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">Data and coverage</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">What every figure means, where it comes from, how fresh it is, and how much is on file for each country.</p>
        </div>
        <nav className="flex gap-2 text-sm print:hidden">
          <Link href="/world" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">World view</Link>
          <Link href="/" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Industry console</Link>
        </nav>
      </header>

      {load.state === "failed" && <EmptyState title="The catalog could not be loaded">The data service returned an error.</EmptyState>}
      {data?.status === "not_connected" && (
        <EmptyState title="Data backend not connected">The dictionary below needs no database; freshness and coverage appear once <code>DATABASE_URL</code> is set and data is loaded.</EmptyState>
      )}

      <section className="card p-4" data-testid="data-dictionary">
        <h2 className="section-title">Indicator dictionary</h2>
        <p className="mt-1 text-xs text-slate-600">{INDICATORS.length} country indicators. &quot;Economies&quot; counts countries with at least one value; groups such as &quot;World&quot; are not counted.</p>
        {INDICATOR_CATEGORIES.map((category) => (
          <div key={category} className="mt-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{category}</div>
            <div className="mt-1 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr><th className="w-[22%] px-3 py-2">Indicator</th><th className="w-[34%] px-3 py-2">What it is</th><th className="px-3 py-2">Unit</th><th className="px-3 py-2">Source and its code</th><th className="px-3 py-2">Kind</th>{connected && <><th className="px-3 py-2 text-right">Economies</th><th className="px-3 py-2">Latest</th></>}</tr>
                </thead>
                <tbody>
                  {INDICATORS.filter((i) => i.category === category).map((i) => {
                    const r = reach.get(i.id);
                    const d = datasets.get(i.dataset);
                    return (
                      <tr key={i.id} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-1.5"><Link href={{ pathname: "/world", query: { indicator: i.id } }} className="font-medium text-slate-900 underline-offset-2 hover:underline">{i.label}</Link></td>
                        <td className="px-3 py-1.5 text-slate-700">{i.description}</td>
                        <td className="px-3 py-1.5 text-slate-700">{i.unit}</td>
                        <td className="px-3 py-1.5 text-slate-700">{d?.attribution ?? i.dataset}<div className="text-slate-500">{i.sourceCode}</div></td>
                        <td className="px-3 py-1.5"><InfoStateBadge state={i.infoState} /></td>
                        {connected && (
                          <>
                            <td className="px-3 py-1.5 text-right tabular-nums">{i.derived ? "where both parts exist" : r?.countries ?? 0}</td>
                            <td className="px-3 py-1.5 text-slate-700">{r?.latest && r.frequency ? formatWorldPeriod(r.latest, r.frequency) : i.derived ? "" : "not loaded"}</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>

      {connected && data && (
        <>
          <section className="card p-4" data-testid="data-freshness">
            <h2 className="section-title">Datasets and when they are refreshed</h2>
            <p className="mt-1 text-xs text-slate-600">
              &quot;Refresh due by&quot; is the last successful refresh plus the age this app allows for the dataset. It is this app&apos;s schedule, not the publisher&apos;s release date.
            </p>
            <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr><th className="px-3 py-2">Dataset</th><th className="px-3 py-2">Publisher</th><th className="px-3 py-2">Publisher updates</th><th className="px-3 py-2">Last refreshed here</th><th className="px-3 py-2">Refresh due by</th><th className="px-3 py-2 text-right">Series on file</th><th className="px-3 py-2">Method</th></tr>
                </thead>
                <tbody>
                  {data.datasets.map((d) => (
                    <tr key={d.id} className="border-t border-slate-100">
                      <td className="px-3 py-1.5 font-medium text-slate-900"><a className="underline-offset-2 hover:underline" href={d.sourceUrl} target="_blank" rel="noreferrer">{d.name}</a></td>
                      <td className="px-3 py-1.5 text-slate-700">{d.publisher}</td>
                      <td className="px-3 py-1.5 text-slate-700">{d.refreshCadence}</td>
                      <td className="px-3 py-1.5 text-slate-700">{d.lastSuccess ? d.lastSuccess.slice(0, 10) : "never"}</td>
                      <td className="px-3 py-1.5">{d.dueBy ? <span className={d.isStale ? "font-semibold text-amber-700" : "text-slate-700"}>{d.dueBy}{d.isStale ? " (overdue)" : ""}</span> : <span className="text-slate-500">not loaded</span>}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{d.series.toLocaleString("en-US")}</td>
                      <td className="px-3 py-1.5">{d.methodologyUrl ? <a className="text-slate-700 underline" href={d.methodologyUrl} target="_blank" rel="noreferrer">How it is made</a> : <span className="text-slate-400">no link</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card p-4" data-testid="data-coverage">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="section-title">Coverage by country</h2>
                <p className="mt-1 text-xs text-slate-600">How many of the {total} published indicators have at least one value for each economy. Fewer does not mean a worse economy, only less on file.</p>
              </div>
              <label className="text-xs font-medium text-slate-600 print:hidden">
                Find a country
                <input data-testid="coverage-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="mt-1 block w-56 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
              </label>
            </div>
            <div className="mt-2 max-h-[520px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr><th className="px-3 py-2">Economy</th><th className="px-3 py-2">Region</th><th className="px-3 py-2 text-right">Indicators</th><th className="px-3 py-2">Share of all indicators</th><th className="px-3 py-2">Trade by partner and product</th><th className="px-3 py-2">Industry breakdown</th></tr>
                </thead>
                <tbody>
                  {coverage.map((c) => (
                    <tr key={c.iso3} className="border-t border-slate-100">
                      <td className="px-3 py-1.5"><Link href={{ pathname: "/world", query: { country: c.iso3 } }} className="font-medium text-slate-900 underline-offset-2 hover:underline">{c.name}</Link></td>
                      <td className="px-3 py-1.5 text-slate-600">{c.region}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{c.indicators} of {total}</td>
                      <td className="px-3 py-1.5"><div className="h-2 w-40 rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full" style={{ width: `${Math.min(100, (c.indicators / total) * 100)}%`, background: "#257de0" }} /></div></td>
                      <td className="px-3 py-1.5 text-slate-700">{c.trade ? "Yes" : "No"}</td>
                      <td className="px-3 py-1.5 text-slate-700">{c.industries ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <section className="card p-4" data-testid="data-api">
        <h2 className="section-title">Reading the data from your own tools</h2>
        <p className="mt-1 text-xs text-slate-600">Each screen reads from an address that returns the same figures as data (JSON). They are read-only, need no key on this deployment, and carry the same labels and sources as the screens.</p>
        <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Address</th><th className="px-3 py-2">What it returns</th></tr></thead>
            <tbody>
              {API_ROUTES.map((r) => (
                <tr key={r.path} className="border-t border-slate-100 align-top"><td className="px-3 py-1.5"><code className="text-[11px] text-slate-900">{r.path}</code></td><td className="px-3 py-1.5 text-slate-700">{r.returns}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
