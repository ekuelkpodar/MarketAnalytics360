"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { IndustryResearch, IndustryRow } from "../../lib/server/research";
import type { Cell } from "../../lib/research/industry";
import { composite } from "../../lib/research/industry";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import { fmt, ResearchNav, signed, Sources, useJson } from "./common";

type Metric = "relativeMean" | "absoluteMean" | "realMean";
const METRICS: { id: Metric; label: string }[] = [
  { id: "relativeMean", label: "Return vs U.S. market (points a year)" },
  { id: "absoluteMean", label: "Nominal return (% a year)" },
  { id: "realMean", label: "Real return (% a year)" }
];
const CORE = ["goldilocks", "reflation", "stagflation", "disinflationary_slowdown", "recession", "persistent_high_inflation", "monetary_tightening", "monetary_easing", "credit_contraction", "volatility_expansion", "hawk_inflationary", "hawk_deflationary", "secular_expansion", "bubble_collapse"];

const CLASS_STYLE: Record<string, string> = {
  strong_positive: "ring-2 ring-emerald-700",
  positive: "ring-1 ring-emerald-600",
  negative: "ring-1 ring-rose-600",
  strong_negative: "ring-2 ring-rose-700"
};
const CLASS_LABEL: Record<string, string> = {
  strong_positive: "Strong positive", positive: "Positive", neutral: "No significant difference", negative: "Negative", strong_negative: "Strong negative", insufficient: "Insufficient evidence"
};

/** Diverging color for a value; gray when there is no evidence. */
function color(c: Cell | undefined, metric: Metric) {
  if (!c || c.classification === "insufficient") return "#e5e7eb";
  const v = c[metric];
  if (v === null) return "#e5e7eb";
  const center = metric === "relativeMean" ? 0 : metric === "realMean" ? 0 : 3;
  const t = Math.max(-1, Math.min(1, (v - center) / (metric === "relativeMean" ? 10 : 20)));
  // Cells that fail the false-discovery test stay pale, so color strength tracks evidence and not only size.
  const a = Math.abs(t) * (c.classification === "neutral" ? 0.3 : 0.75);
  return t >= 0 ? `rgba(42,157,143,${0.1 + a})` : `rgba(209,73,91,${0.1 + a})`;
}

export default function IndustryRegimesView() {
  const r = useJson<IndustryResearch>("/api/industries/regime-matrix");
  const [metric, setMetric] = useState<Metric>("relativeMean");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [fit, setFit] = useState("all");
  const [allRegimes, setAllRegimes] = useState(false);
  const [sortBy, setSortBy] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const data = r.state === "done" && r.data.status === "ok" ? r.data : null;

  const regimes = useMemo(() => (data ? data.regimes.filter((g) => g.detection !== "not-modeled" && (allRegimes || CORE.includes(g.id))) : []), [data, allRegimes]);
  const categories = useMemo(() => (data ? [...new Set(data.rows.map((x) => x.category))].sort() : []), [data]);
  const rows = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const out = data.rows.filter((x) => (!q || x.name.toLowerCase().includes(q) || x.portfolios.some((p) => p.toLowerCase().includes(q))) && (category === "all" || x.category === category) && (fit === "all" || x.fit === fit));
    if (sortBy) {
      const val = (x: IndustryRow) => {
        const c = x.cells.find((y) => y.regime === sortBy);
        return c && c.classification !== "insufficient" && c[metric] !== null ? (c[metric] as number) : -Infinity;
      };
      out.sort((a, b) => val(b) - val(a));
    }
    return out;
  }, [data, query, category, fit, sortBy, metric]);
  const w = useMemo(() => weights ?? data?.defaultWeights ?? {}, [weights, data]);
  const ranking = useMemo(() => {
    if (!data) return [];
    return data.rows
      .map((x) => ({ row: x, score: x.resilience ? composite(x.resilience.scores, w) : null }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [data, w]);
  const row = data?.rows.find((x) => x.industryId === selected) ?? null;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="industry-regimes-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360 · Regime intelligence</div>
          <h1 className="text-2xl font-semibold text-slate-900">Industries across economic regimes</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            How the U.S. stock-market portfolio mapped to each of the 93 industries did in each regime since 1926: investment returns only, tested together with false-discovery control. Gray means too little evidence, not zero.
          </p>
        </div>
        <ResearchNav current="/industries/regimes" />
      </header>
      {r.state === "loading" && <div className="text-sm text-slate-500">Loading… the first request computes every cell and can take several seconds.</div>}
      {(r.state === "failed" || (r.state === "done" && !data)) && <EmptyState title="No industry history on file">Run <code>m360 ingest history</code> to load the Fama-French industry portfolios.</EmptyState>}
      {data && (
        <>
          <section className="card space-y-3 p-4" data-testid="regime-matrix">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <select aria-label="Metric" value={metric} onChange={(e) => setMetric(e.target.value as Metric)} className="rounded border border-slate-300 px-2 py-1" data-testid="matrix-metric">
                {METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              <input aria-label="Search industries" placeholder="Search industry or portfolio" value={query} onChange={(e) => setQuery(e.target.value)} className="rounded border border-slate-300 px-2 py-1" data-testid="matrix-search" />
              <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
                <option value="all">All categories</option>
                {categories.map((c) => <option key={c}>{c}</option>)}
              </select>
              <select aria-label="Mapping fit" value={fit} onChange={(e) => setFit(e.target.value)} className="rounded border border-slate-300 px-2 py-1">
                <option value="all">Any mapping fit</option>
                {["exact", "partial", "proxy", "unavailable"].map((f) => <option key={f}>{f}</option>)}
              </select>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={allRegimes} onChange={(e) => setAllRegimes(e.target.checked)} /> All {data.regimes.filter((g) => g.detection !== "not-modeled").length} regimes</label>
              <a href={`/api/industries/regime-matrix?format=csv&metric=${metric}`} className="ml-auto rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50" data-testid="matrix-csv">Download CSV</a>
              <InfoStateBadge state="derived" />
            </div>
            <div className="overflow-x-auto">
              <table className="text-[11px]">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-white px-2 text-left align-bottom">Industry ({rows.length})</th>
                    <th className="px-1 align-bottom">Fit</th>
                    {regimes.map((g) => (
                      <th key={g.id} className="h-28 w-9 align-bottom">
                        <button type="button" onClick={() => setSortBy(sortBy === g.id ? null : g.id)} title={`Sort by ${g.name}`} className={`whitespace-nowrap [writing-mode:vertical-rl] rotate-180 ${sortBy === g.id ? "font-bold text-slate-900" : "text-slate-600"}`}>{g.name}</button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.industryId} data-industry={x.industryId} className={selected === x.industryId ? "bg-slate-100" : ""}>
                      <td className="sticky left-0 z-10 max-w-[14rem] truncate bg-white px-2">
                        <button type="button" onClick={() => setSelected(x.industryId)} className="text-left text-slate-800 hover:underline" title={x.portfolios.join(" + ") || "No portfolio"}>{x.name}</button>
                      </td>
                      <td className="px-1 text-slate-500">{x.fit}</td>
                      {regimes.map((g) => {
                        const c = x.cells.find((y) => y.regime === g.id);
                        const v = c ? c[metric] : null;
                        return (
                          <td key={g.id} className="p-0.5">
                            <div
                              className={`h-5 w-8 rounded-sm text-center leading-5 ${CLASS_STYLE[c?.classification ?? ""] ?? ""}`}
                              style={{ background: color(c, metric) }}
                              title={c ? `${x.name} · ${g.name}\n${CLASS_LABEL[c.classification]}\n${metric === "relativeMean" ? "vs market" : metric === "realMean" ? "real" : "nominal"}: ${fmt(v)} a year · 95% CI on relative ${fmt(c.ciLow)} to ${fmt(c.ciHigh)}\n${c.months} months, ${c.episodes} episodes${c.p !== null ? ` · p=${c.p.toFixed(3)}${c.discovery ? " (passes FDR)" : ""}` : ""}` : "No data"}
                            >
                              {c && c.classification !== "insufficient" && v !== null ? Math.round(v) : ""}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500">Green above, red below the market (or above/below 0% real, 3% nominal). Pale cells are not statistically distinguishable from the market; outlined, saturated cells pass the false-discovery test (thick outline: at least 5 points a year). Click a column name to sort, an industry to see its evidence.</p>
          </section>

          {row && <IndustryDetail row={row} data={data} />}

          <section className="card space-y-3 p-4" data-testid="resilience-ranking">
            <div className="flex flex-wrap items-center gap-2"><h2 className="section-title">Resilience ranking</h2><InfoStateBadge state="derived" /></div>
            <p className="text-xs text-slate-600">Score = weighted average of percentile ranks (0–100, higher is more resilient) across the measured components. Change the weights to see how the ranking moves; an industry missing a weighted component has no score.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {data.resilienceComponents.map((c) => (
                <label key={c.id} className={`text-xs ${c.measured ? "text-slate-700" : "text-slate-400"}`} title={c.basis}>
                  {c.label}
                  {c.measured ? (
                    <input type="range" min={0} max={3} step={0.5} value={w[c.id] ?? 0} onChange={(e) => setWeights({ ...w, [c.id]: Number(e.target.value) })} className="block w-full" aria-label={`${c.label} weight`} />
                  ) : <span className="block italic">not measured: {c.basis}</span>}
                </label>
              ))}
            </div>
            <ol className="grid gap-x-6 text-xs sm:grid-cols-2">
              {ranking.slice(0, 30).map(({ row: x, score }, i) => (
                <li key={x.industryId} className="flex justify-between border-b border-slate-100 py-0.5">
                  <button type="button" className="text-left hover:underline" onClick={() => setSelected(x.industryId)}>{i + 1}. {x.name} <span className="text-slate-400">({x.fit})</span></button>
                  <span className="tabular-nums">{fmt(score, 0)}</span>
                </li>
              ))}
            </ol>
            <p className="text-[11px] text-slate-500">Industries sharing the same portfolio get the same score. Unmapped industries are listed last without a score.</p>
          </section>

          <section className="card p-4 text-xs text-slate-600">
            <h2 className="section-title">Method</h2>
            <ul className="mt-2 list-disc space-y-1 pl-4">{data.method.map((m) => <li key={m}>{m}</li>)}</ul>
            <p className="mt-2">Model {data.model}; mapping {data.taxonomyVersion}. See <Link href={"/research" as never} className="underline">the research library</Link> for the full methodology.</p>
          </section>
        </>
      )}
      <Sources datasets={data?.datasets ?? []} />
    </main>
  );
}

export function IndustryDetail({ row, data }: { row: IndustryRow; data: Pick<IndustryResearch, "regimes" | "resilienceComponents" | "rows"> }) {
  const tested = row.cells.filter((c) => c.classification !== "insufficient").sort((a, b) => (b.relativeMean ?? 0) - (a.relativeMean ?? 0));
  const overlaps = row.overlapGroup ? data.rows.filter((x) => x.overlapGroup === row.overlapGroup && x.industryId !== row.industryId) : [];
  const name = (id: string) => data.regimes.find((g) => g.id === id)?.name ?? id;
  return (
    <section className="card space-y-3 p-4" data-testid="industry-regime-detail">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-slate-900">{row.name}</h2>
        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">mapping: {row.fit}, {row.confidence} confidence</span>
        {row.firstMonth && <span className="text-xs text-slate-500">returns from {row.firstMonth}</span>}
      </div>
      <p className="text-xs text-slate-600">{row.portfolios.length ? `Fama-French portfolio${row.portfolios.length > 1 ? "s (equal-weighted)" : ""}: ${row.portfolios.join(", ")}. ` : ""}{row.rationale}</p>
      {overlaps.length > 0 && <p className="text-xs text-amber-700">Shares its portfolio with {overlaps.map((x) => x.name).join(", ")}: their results are the same evidence, not independent confirmation.</p>}
      {row.fit === "unavailable" ? (
        <p className="text-sm text-slate-500">No adequate market return series for this industry, so no regime statistics are shown.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">Regime results (investment returns)</h3><InfoStateBadge state="derived" /></div>
            <table className="mt-1 w-full text-xs">
              <thead className="text-slate-500"><tr><th className="text-left">Regime</th><th className="text-right">vs market</th><th className="text-right">95% CI</th><th className="text-right">Real</th><th className="text-right">Months</th><th className="text-left pl-2">Result</th></tr></thead>
              <tbody>
                {tested.map((c) => (
                  <tr key={c.regime} className="border-t border-slate-100">
                    <td>{name(c.regime)}</td><td className="text-right tabular-nums">{signed(c.relativeMean)}</td><td className="text-right tabular-nums">{signed(c.ciLow)} to {signed(c.ciHigh)}</td>
                    <td className="text-right tabular-nums">{fmt(c.realMean)}</td><td className="text-right tabular-nums">{c.months}</td><td className="pl-2">{CLASS_LABEL[c.classification]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-slate-500">{row.cells.length - tested.length} regimes have insufficient evidence for this series.</p>
          </div>
          <div className="space-y-3">
            {row.exposure && (
              <div>
                <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">Estimated sensitivities</h3><InfoStateBadge state="estimated" /></div>
                <table className="mt-1 w-full text-xs">
                  <thead className="text-slate-500"><tr><th className="text-left">Factor</th><th className="text-right">Beta</th><th className="text-right">95% CI</th><th className="text-right">1st / 2nd half</th><th className="text-right">VIF</th></tr></thead>
                  <tbody>{row.exposure.coefficients.map((c) => (
                    <tr key={c.factor} className={`border-t border-slate-100 ${c.discovery ? "font-semibold" : ""}`}>
                      <td>{c.factor}</td><td className="text-right tabular-nums">{c.beta.toFixed(2)}</td><td className="text-right tabular-nums">{c.ciLow.toFixed(2)} to {c.ciHigh.toFixed(2)}</td>
                      <td className="text-right tabular-nums">{fmt(c.firstHalf, 2)} / {fmt(c.secondHalf, 2)}</td><td className="text-right tabular-nums">{c.vif.toFixed(1)}</td>
                    </tr>
                  ))}</tbody>
                </table>
                <p className="mt-1 text-[11px] text-slate-500">
                  {row.exposure.period}, {row.exposure.n} months. R² {row.exposure.r2.toFixed(2)}, out-of-sample R² from 2000 {fmt(row.exposure.holdoutR2, 2)}. Residual autocorrelation {row.exposure.residualAutocorrelation.toFixed(2)}, excess kurtosis {row.exposure.residualExcessKurtosis.toFixed(1)}. Bold = passes the false-discovery test. HAC standard errors.
                </p>
              </div>
            )}
            {row.hypotheses.length > 0 && (
              <div>
                <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">Structural hypotheses (not estimates)</h3><InfoStateBadge state="hypothetical" /></div>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {row.hypotheses.map((h) => <li key={h.dimension}><span className="font-medium">{h.label}:</span> {h.sign === "mixed" ? "mixed" : h.sign > 0 ? "expected to benefit" : "expected to suffer"} <span className="text-slate-500">— {h.rationale.join(" ")}</span></li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
