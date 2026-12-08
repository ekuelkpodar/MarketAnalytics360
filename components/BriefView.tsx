"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { briefToMarkdown, buildBrief } from "../lib/brief";
import { WorldSummary } from "../lib/overview";
import { RiskMap } from "../lib/risk";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; summary: WorldSummary; risk: RiskMap | null };

export default function BriefView() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let cancelled = false;
    Promise.all([fetch("/api/world/summary"), fetch("/api/risk")])
      .then(async ([a, b]) => {
        const summary = (await a.json()) as WorldSummary;
        const risk = b.ok ? ((await b.json()) as RiskMap) : null;
        if (!cancelled) setLoad(a.ok && summary.status !== "error" ? { state: "done", summary, risk } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, []);

  const summary = load.state === "done" ? load.summary : null;
  const risk = load.state === "done" ? load.risk : null;
  const sections = useMemo(() => (summary?.status === "ok" ? buildBrief(summary, risk) : []), [summary, risk]);
  const datasets = useMemo(() => {
    const all = [...(summary?.datasets ?? []), ...(risk?.datasets ?? [])];
    return all.filter((d, i) => all.findIndex((x) => x.id === d.id) === i);
  }, [summary, risk]);
  const refreshed = datasets.map((d) => d.lastSuccess ?? "").sort().pop()?.slice(0, 10) ?? null;

  const download = () => {
    const text = briefToMarkdown(sections, refreshed ?? "undated", datasets.map((d) => `${d.attribution}, ${d.name}`));
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `world-economy-brief-${refreshed ?? "undated"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 py-6" data-testid="brief-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">World economy brief</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">The state of the world economy in plain sentences{refreshed ? `, from data last refreshed on ${refreshed}` : ""}.</p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm print:hidden">
          <Link href="/overview" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Global dashboard</Link>
          {sections.length > 0 && <button type="button" data-testid="brief-download" onClick={download} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Download as text</button>}
          <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Print or save as PDF</button>
        </nav>
      </header>

      {load.state === "loading" && <div className="text-sm text-slate-500">Loading…</div>}
      {load.state === "failed" && <EmptyState title="The brief could not be built">The data service returned an error. Nothing is shown in its place.</EmptyState>}
      {summary?.status === "not_connected" && <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest global</code> (see README).</EmptyState>}
      {summary?.status === "no_data" && <EmptyState title="No country data loaded yet">Run <code>m360 ingest global</code> (see README).</EmptyState>}

      {sections.length > 0 && (
        <article className="card space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600" data-testid="brief-method">
            <InfoStateBadge state="derived" />
            <span>Every sentence is assembled by fixed rules from published figures on file. No language model is involved and no commentary is added; where a figure is missing, its sentence is left out.</span>
          </div>
          {sections.map((s) => (
            <section key={s.id} data-testid={`brief-${s.id}`}>
              <h2 className="text-base font-semibold text-slate-900">{s.title}</h2>
              <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-800">
                {s.items.map((item, i) => (
                  <li key={i}>
                    {item.text}
                    {item.href && <> <a href={item.href} className="whitespace-nowrap text-xs font-medium text-blue-700 underline underline-offset-2 print:hidden">See the figures</a></>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="border-t border-slate-200 pt-3 text-[11px] text-slate-500" data-testid="brief-sources">
            Sources: {datasets.map((d, i) => <span key={d.id}>{i > 0 && "; "}<a className="underline" href={d.sourceUrl} target="_blank" rel="noreferrer">{d.attribution}</a>, {d.name}</span>)}.
            IMF figures for the year in progress are projections.
          </div>
        </article>
      )}
    </main>
  );
}
