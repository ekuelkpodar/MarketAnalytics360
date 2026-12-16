"use client";

import { useMemo, useState } from "react";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import { AFFILIATION, RegimeChip, ResearchNav, useJson } from "./common";
import ResearchAsk from "./ResearchAsk";

type Regime = { id: string; name: string; family: string; parent: string | null; definition: string; indicators: string[]; examples: string[]; entry: string; exit: string; frequency: string; detection: string; detectionMethod: string; confidenceMethod: string; references: string[] };
type Definitions = { version: string; regimes: Regime[] };
type Library = {
  sources: { id: string; name: string; homepage?: string; licence?: string; redistribution?: string }[];
  datasets: { id: string; name: string; sourceId: string; refreshCadence?: string; description?: string }[];
  citations: string[]; taxonomyVersion: string; mappingVersion: string; affiliation: string;
};

const DOCS: [string, string][] = [
  ["DRAGON_RESEARCH.md", "The Dragon portfolio idea, what is published, what is reconstructed and what is ours"],
  ["REGIME_TAXONOMY.md", "Every regime: definition, indicators, entry and exit, detection"],
  ["REGIME_DETECTION.md", "Rule, statistical and transition layers; point-in-time handling"],
  ["INDUSTRY_REGIME_MAPPING.md", "How 93 industries map to return portfolios, with fit labels and overlaps"],
  ["QUANTITATIVE_METHODOLOGY.md", "Statistics: Newey-West, false discovery, regressions, bootstraps"],
  ["PORTFOLIO_BACKTESTING.md", "Sleeves, costs, leverage, rebalancing, benchmarks, metrics"],
  ["HISTORICAL_DATA_SOURCES.md", "Every long-history source, its coverage and licence"],
  ["NETWORK_PROPAGATION.md", "How shocks move through the input-output and trade links"],
  ["MODEL_VALIDATION.md", "Tests, stability checks and what has and has not been validated"],
  ["DATA_LIMITATIONS.md", "What the data cannot show"],
  ["IMPLEMENTATION_ROADMAP.md", "What is built, what is planned"]
];

export default function ResearchLibraryView() {
  const defs = useJson<Definitions>("/api/regimes/definitions");
  const lib = useJson<Library>("/api/research/evidence");
  const [family, setFamily] = useState("all");
  const [q, setQ] = useState("");
  const regimes = useMemo(() => (defs.state === "done" ? defs.data.regimes : []), [defs]);
  const families = useMemo(() => [...new Set(regimes.map((r) => r.family))], [regimes]);
  const shown = regimes.filter((r) => (family === "all" || r.family === family) && (!q || `${r.name} ${r.definition}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="research-library-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360 · Research library</div>
          <h1 className="text-2xl font-semibold text-slate-900">Regime taxonomy, methods and sources</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">Every regime the engines can name, how each is detected, the data behind it, and the published research it draws on.</p>
        </div>
        <ResearchNav current="/research" />
      </header>

      <ResearchAsk examples={["Which industries did best relative to the market in stagflation, and is the evidence strong?", "How did the Dragon-inspired portfolio compare with 60/40 in its worst drawdown?", "What regime is the U.S. in now, and how confident is the call?"]} />

      <section className="card space-y-3 p-4" data-testid="taxonomy">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="section-title">Regime taxonomy {defs.state === "done" && <span className="font-normal text-slate-500">({regimes.length} regimes, version {defs.data.version})</span>}</h2>
          <select aria-label="Family" value={family} onChange={(e) => setFamily(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm">
            <option value="all">All families</option>
            {families.map((f) => <option key={f}>{f}</option>)}
          </select>
          <input aria-label="Search regimes" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm" />
        </div>
        {defs.state === "failed" && <EmptyState title="Taxonomy unavailable" />}
        <div className="grid gap-2 md:grid-cols-2">
          {shown.map((r) => (
            <details key={r.id} className="rounded border border-slate-200 p-2 text-xs" data-regime={r.id}>
              <summary className="cursor-pointer">
                <RegimeChip id={r.id} /> <span className="text-slate-500">{r.family} · {r.detection === "not-modeled" ? "not modeled" : r.detection === "event-label" ? "dated events only" : "rule-detected"}</span>
              </summary>
              <dl className="mt-1 space-y-0.5 text-slate-700">
                <div><dt className="inline font-semibold">Definition: </dt><dd className="inline">{r.definition}</dd></div>
                <div><dt className="inline font-semibold">Indicators: </dt><dd className="inline">{r.indicators.join("; ")}</dd></div>
                <div><dt className="inline font-semibold">Entry: </dt><dd className="inline">{r.entry}</dd></div>
                <div><dt className="inline font-semibold">Exit: </dt><dd className="inline">{r.exit}</dd></div>
                <div><dt className="inline font-semibold">Detection: </dt><dd className="inline">{r.detectionMethod}</dd></div>
                <div><dt className="inline font-semibold">Confidence: </dt><dd className="inline">{r.confidenceMethod}</dd></div>
                <div><dt className="inline font-semibold">Examples: </dt><dd className="inline">{r.examples.join("; ")}</dd></div>
                <div><dt className="inline font-semibold">Frequency: </dt><dd className="inline">{r.frequency}</dd></div>
                {r.references.length > 0 && <div><dt className="inline font-semibold">References: </dt><dd className="inline">{r.references.join("; ")}</dd></div>}
              </dl>
            </details>
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4 text-xs text-slate-700" data-testid="methodology-docs">
          <h2 className="section-title">Methodology documents</h2>
          <p className="mt-1 text-slate-500">In the repository under <code>docs/</code>.</p>
          <ul className="mt-2 space-y-1">{DOCS.map(([f, d]) => <li key={f}><code className="font-semibold">{f}</code> — {d}</li>)}</ul>
        </div>
        <div className="card p-4 text-xs text-slate-700" data-testid="library-sources">
          <div className="flex items-center gap-2"><h2 className="section-title">Data sources</h2><InfoStateBadge state="observed" /></div>
          {lib.state === "done" && (
            <ul className="mt-2 space-y-1">
              {lib.data.datasets.map((d) => {
                const s = lib.data.sources.find((x) => x.id === d.sourceId);
                return <li key={d.id}><span className="font-semibold">{d.name}</span> <span className="text-slate-500">({s?.name ?? d.sourceId}{d.refreshCadence ? `, refreshed ${d.refreshCadence}` : ""}{s?.redistribution === "restricted" ? ", calculations only" : ""})</span></li>;
              })}
            </ul>
          )}
        </div>
      </section>

      {lib.state === "done" && (
        <section className="card p-4 text-xs text-slate-700" data-testid="citations">
          <h2 className="section-title">Citations</h2>
          <ul className="mt-2 list-disc space-y-0.5 pl-4">{lib.data.citations.map((c) => <li key={c}>{c}</li>)}</ul>
          <p className="mt-2 text-slate-500">Taxonomy {lib.data.taxonomyVersion}; industry mapping {lib.data.mappingVersion}.</p>
        </section>
      )}
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{AFFILIATION}</div>
    </main>
  );
}
