"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import type { CountryRegime, UsRegimeReport } from "../../lib/server/research";
import { DatasetInfo } from "../../lib/observedTypes";
import { Call } from "../../lib/research/regimes";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import WorldMap from "../world/WorldMap";
import ResearchAsk from "./ResearchAsk";
import { fmt, REGIME_COLORS, RegimeChip, regimeLabel, ResearchNav, Sources, useJson } from "./common";

const QUADS = ["goldilocks", "reflation", "stagflation", "disinflationary_slowdown"];
const DIM_TITLE: Record<Call["dimension"], string> = {
  growth_inflation: "Growth and inflation", monetary: "Monetary policy", credit: "Credit conditions", volatility: "Volatility", secular: "Secular (Hawk and Serpent)"
};

function CallCard({ c }: { c: Call }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3" data-testid={`call-${c.dimension}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{DIM_TITLE[c.dimension]}</div>
        <span className="text-[11px] text-slate-500">{c.month}</span>
      </div>
      <div className="mt-1"><RegimeChip id={c.regime} confidence={c.confidence} /></div>
      <p className="mt-2 text-xs text-slate-700">{c.rationale}</p>
      {c.inputs.length > 0 && (
        <table className="mt-2 w-full text-[11px]">
          <tbody>
            {c.inputs.map((i) => (
              <tr key={i.name} className="border-t border-slate-100">
                <td className="py-0.5 pr-2 text-slate-600">{i.name}</td>
                <td className="py-0.5 text-right font-medium tabular-nums text-slate-900">{fmt(i.value, 2)} <span className="font-normal text-slate-500">{i.unit}</span></td>
                <td className="py-0.5 pl-2 text-right text-slate-400">{i.month ?? "missing"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <details className="mt-1 text-[11px] text-slate-500">
        <summary className="cursor-pointer">Thresholds</summary>
        {c.thresholds}
      </details>
    </div>
  );
}

type CountriesResponse = { status: string; model: string; asOf: string; countries: CountryRegime[]; datasets: DatasetInfo[] };

export default function RegimesView() {
  const [band, setBand] = useState(0.25);
  const [horizon, setHorizon] = useState(6);
  const [lag, setLag] = useState(0);
  const q = `band=${band}&horizon=${horizon}&lag=${lag}`;
  const us = useJson<UsRegimeReport>(`/api/regimes?${q}`);
  const cs = useJson<CountriesResponse>(`/api/regimes/countries?${q}`);
  const [region, setRegion] = useState("");
  const [income, setIncome] = useState("");
  const [quad, setQuad] = useState("");
  const [confidence, setConfidence] = useState("");
  const [freshOnly, setFreshOnly] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const countries = useMemo(() => (cs.state === "done" ? cs.data.countries : []), [cs]);
  const regions = [...new Set(countries.map((c) => c.region).filter(Boolean) as string[])].sort();
  const incomes = [...new Set(countries.map((c) => c.incomeGroup).filter(Boolean) as string[])].sort();
  const shown = countries.filter((c) => (!region || c.region === region) && (!income || c.incomeGroup === income) && (!quad || c.quadrant === quad) && (!confidence || c.quadrantConfidence === confidence) && (!freshOnly || !c.stale));
  const dist = [...QUADS, "unknown"].map((id) => ({ id, name: regimeLabel(id), count: shown.filter((c) => c.quadrant === id).length }));
  const mapValues = new Map(shown.filter((c) => QUADS.includes(c.quadrant)).map((c) => [c.iso3, { shown: QUADS.indexOf(c.quadrant), label: `${regimeLabel(c.quadrant)} (${c.quadrantConfidence}, ${c.month})` }]));
  const bins = QUADS.map((id, i) => ({ from: i, to: i + 1, color: REGIME_COLORS[id], dark: true }));
  const detail = picked ? countries.find((c) => c.iso3 === picked) ?? null : null;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="regimes-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360 · Regime intelligence</div>
          <h1 className="text-2xl font-semibold text-slate-900">Economic and financial regimes</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Transparent rules classify each economy by the direction of growth and inflation, monetary policy, credit and volatility, and the United States by its secular
            (Hawk and Serpent) conditions over the past ten years. Every call shows its inputs, their dates and the thresholds. A call is a rule output, not a probability.
          </p>
        </div>
        <ResearchNav current="/regimes" />
      </header>

      <section className="card flex flex-wrap items-end gap-4 p-4 text-sm" data-testid="regime-options">
        <label className="flex flex-col text-xs text-slate-600">Neutral band (× std. dev.)
          <select value={band} onChange={(e) => setBand(Number(e.target.value))} className="mt-1 rounded border border-slate-300 px-2 py-1 text-sm">
            {[0, 0.25, 0.5, 1].map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="flex flex-col text-xs text-slate-600">Momentum horizon (months)
          <select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className="mt-1 rounded border border-slate-300 px-2 py-1 text-sm">
            {[3, 6, 12].map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label className="flex flex-col text-xs text-slate-600">Publication delay (months)
          <select value={lag} onChange={(e) => setLag(Number(e.target.value))} className="mt-1 rounded border border-slate-300 px-2 py-1 text-sm">
            {[0, 1, 2].map((b) => <option key={b} value={b}>{b === 0 ? "0 (retrospective)" : b}</option>)}
          </select>
        </label>
        <p className="max-w-md text-xs text-slate-500">A wider band switches less often but reacts later. A publication delay shows what the rules would have said with data that was out at the time (values as now published).</p>
      </section>

      <section className="space-y-3" data-testid="us-regimes">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="section-title">United States, latest calls</h2>
          <InfoStateBadge state="derived" />
        </div>
        {us.state === "loading" && <div className="text-sm text-slate-500">Loading…</div>}
        {us.state === "failed" && <EmptyState title="Regime data could not be loaded">Run <code>m360 ingest history</code> to load the long U.S. history.</EmptyState>}
        {us.state === "done" && us.data.status !== "ok" && <EmptyState title="No regime data on file">Connect a database and run <code>m360 ingest history</code>.</EmptyState>}
        {us.state === "done" && us.data.status === "ok" && us.data.latest && (
          <>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">{us.data.latest.calls.map((c) => <CallCard key={c.dimension} c={c} />)}</div>
            <div className="card space-y-2 p-4 text-xs text-slate-700">
              <div><span className="font-semibold">Other rules active:</span> {us.data.latest.flags.length ? us.data.latest.flags.map((f) => <span key={f} className="mr-1"><RegimeChip id={f} /></span>) : "none"}</div>
              <div><span className="font-semibold">Dated events in progress:</span> {us.data.latest.events.length ? [...new Set(us.data.latest.events.map((e) => e.event))].map((e) => us.data.events.find((x) => x.id === e)?.name).join("; ") : "none"} <span className="text-slate-500">(historical research labels)</span></div>
              {us.data.hmm && (
                <div data-testid="hmm-check">
                  <span className="font-semibold">Statistical cross-check</span> <InfoStateBadge state="estimated" />: a two-state hidden Markov model on monthly market returns, refitted yearly on data available at the time, puts {fmt((us.data.hmm.latest ?? NaN) * 100, 0)}% filtered weight on its turbulent state ({us.data.hmm.latestMonth}). It agreed with the rule-based volatility call in {fmt((us.data.hmm.agreement ?? NaN) * 100, 0)}% of months. Not validated as a forecast.
                </div>
              )}
              <div data-testid="band-sensitivity">
                <span className="font-semibold">Sensitivity to the neutral band</span> (latest growth-inflation call and how often it switches):{" "}
                {us.data.stability.sensitivity.map((s) => <span key={s.band} className="mr-3">band {s.band}: {regimeLabel(s.latest)}, switches {fmt(s.switchRate * 100, 1)}% of months</span>)}
              </div>
            </div>
            {us.data.transitions && (
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="card p-4" data-testid="transition-matrix">
                  <h3 className="text-sm font-semibold text-slate-800">Month-to-month transitions since 1920 (U.S.)</h3>
                  <table className="mt-2 w-full text-xs">
                    <thead><tr><th className="text-left text-slate-500">From \ to</th>{us.data.transitions.states.map((s) => <th key={s} className="px-1 text-right font-medium text-slate-600">{regimeLabel(s)}</th>)}</tr></thead>
                    <tbody>
                      {us.data.transitions.states.map((s, i) => (
                        <tr key={s} className="border-t border-slate-100">
                          <td className="py-1 text-slate-700">{regimeLabel(s)}</td>
                          {us.data.transitions!.probabilities[i].map((p, j) => <td key={j} className="px-1 text-right tabular-nums" title={`${us.data.transitions!.counts[i][j]} months`}>{p === null ? "n/a" : `${(p * 100).toFixed(0)}%`}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[11px] text-slate-500">{us.data.transitions.note}</p>
                </div>
                <div className="card p-4" data-testid="regime-durations">
                  <h3 className="text-sm font-semibold text-slate-800">How long regimes lasted</h3>
                  <table className="mt-2 w-full text-xs">
                    <thead><tr className="text-slate-500"><th className="text-left">Regime</th><th className="text-right">Spells</th><th className="text-right">Median months</th><th className="text-right">Longest</th><th className="text-right">Share of months</th></tr></thead>
                    <tbody>{us.data.transitions.durations.map((d) => <tr key={d.regime} className="border-t border-slate-100"><td className="py-1"><RegimeChip id={d.regime} /></td><td className="text-right">{d.spells}</td><td className="text-right">{fmt(d.medianMonths, 0)}</td><td className="text-right">{d.longestMonths}</td><td className="text-right">{fmt(d.shareOfMonths * 100, 0)}%</td></tr>)}</tbody>
                  </table>
                  <p className="mt-2 text-[11px] text-slate-500">Expected persistence is not shown as a forecast: spell lengths vary widely and the counts are small.</p>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="space-y-3" data-testid="country-regimes">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="section-title">By country</h2>
          <InfoStateBadge state="derived" />
          <span className="text-xs text-slate-500">Economies with monthly consumer prices from the BIS. Growth uses OECD industrial production, or the OECD leading indicator where production is missing.</span>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)} className="rounded border border-slate-300 px-2 py-1"><option value="">All regions</option>{regions.map((r) => <option key={r}>{r}</option>)}</select>
          <select aria-label="Income group" value={income} onChange={(e) => setIncome(e.target.value)} className="rounded border border-slate-300 px-2 py-1"><option value="">All income groups</option>{incomes.map((r) => <option key={r}>{r}</option>)}</select>
          <select aria-label="Growth-inflation regime" data-testid="filter-quadrant" value={quad} onChange={(e) => setQuad(e.target.value)} className="rounded border border-slate-300 px-2 py-1"><option value="">All regimes</option>{[...QUADS, "unknown"].map((r) => <option key={r} value={r}>{regimeLabel(r)}</option>)}</select>
          <select aria-label="Confidence" value={confidence} onChange={(e) => setConfidence(e.target.value)} className="rounded border border-slate-300 px-2 py-1"><option value="">Any confidence</option>{["clear", "borderline", "insufficient"].map((r) => <option key={r}>{r}</option>)}</select>
          <label className="flex items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={freshOnly} onChange={(e) => setFreshOnly(e.target.checked)} /> Only data from the last six months</label>
        </div>
        {cs.state === "done" && countries.length === 0 && <EmptyState title="No country inputs on file">Run <code>m360 ingest current</code> and <code>m360 ingest policy-rates</code>.</EmptyState>}
        {countries.length > 0 && (
          <>
            <div className="grid gap-3 lg:grid-cols-3">
              <div className="card p-3 lg:col-span-2">
                <WorldMap values={mapValues} bins={bins} selected={picked} highlighted={[]} onHover={() => undefined} onSelect={setPicked} />
                <div className="mt-1 flex flex-wrap gap-2 text-[11px]">{QUADS.map((id) => <RegimeChip key={id} id={id} />)}</div>
              </div>
              <div className="card p-3" data-testid="regime-distribution">
                <h3 className="text-sm font-semibold text-slate-800">Distribution ({shown.length} economies)</h3>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={dist} layout="vertical" margin={{ left: 40 }}>
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={120} />
                    <Tooltip />
                    <Bar dataKey="count">{dist.map((d) => <Cell key={d.id} fill={REGIME_COLORS[d.id]} />)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card p-3" data-testid="quadrant-scatter">
              <h3 className="text-sm font-semibold text-slate-800">Growth momentum against inflation momentum</h3>
              <p className="text-[11px] text-slate-500">Change in annual growth and in annual inflation over the momentum horizon, in points. The quadrant call also applies a neutral band, so dots near the axes may keep their earlier call.</p>
              <ResponsiveContainer width="100%" height={320}>
                <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" dataKey="x" name="Growth momentum" tick={{ fontSize: 11 }} label={{ value: "Growth momentum (points)", position: "bottom", fontSize: 11 }} />
                  <YAxis type="number" dataKey="y" name="Inflation momentum" tick={{ fontSize: 11 }} label={{ value: "Inflation momentum", angle: -90, position: "insideLeft", fontSize: 11 }} />
                  <ZAxis range={[40, 40]} />
                  <ReferenceLine x={0} stroke="#64748b" />
                  <ReferenceLine y={0} stroke="#64748b" />
                  <Tooltip content={({ payload }) => {
                    const p = payload?.[0]?.payload as { name: string; x: number; y: number; q: string } | undefined;
                    return p ? <div className="rounded border border-slate-200 bg-white p-2 text-xs shadow">{p.name}: {regimeLabel(p.q)}<br />growth {fmt(p.x, 2)}, inflation {fmt(p.y, 2)}</div> : null;
                  }} />
                  {QUADS.concat("unknown").map((id) => (
                    <Scatter key={id} name={regimeLabel(id)} fill={REGIME_COLORS[id] === "#e5e7eb" ? "#94a3b8" : REGIME_COLORS[id]}
                      data={shown.filter((c) => c.quadrant === id && c.growthMomentum !== null && c.inflationMomentum !== null).map((c) => ({ name: c.name, x: c.growthMomentum, y: c.inflationMomentum, q: c.quadrant }))} />
                  ))}
                </ScatterChart>
              </ResponsiveContainer>
            </div>
            <div className="card overflow-x-auto p-0">
              <table className="w-full text-xs" data-testid="country-regime-table">
                <thead className="bg-slate-50 text-slate-600">
                  <tr><th className="px-2 py-2 text-left">Economy</th><th className="text-left">Growth-inflation</th><th className="text-left">Monetary</th><th className="text-left">Credit</th><th className="text-left">Volatility</th><th className="text-right">Inflation</th><th className="text-right">Policy rate</th><th className="text-right">Stress</th><th className="px-2 text-left">Data</th></tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.iso3} data-iso3={c.iso3} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${picked === c.iso3 ? "bg-slate-50" : ""}`} onClick={() => setPicked(c.iso3)}>
                      <td className="px-2 py-1 font-medium text-slate-800">{c.name}</td>
                      <td><RegimeChip id={c.quadrant} confidence={c.quadrantConfidence} /></td>
                      <td><RegimeChip id={c.monetary} /></td>
                      <td><RegimeChip id={c.credit} /></td>
                      <td><RegimeChip id={c.volatility} /></td>
                      <td className="text-right tabular-nums">{fmt(c.inflation, 1, "%")}</td>
                      <td className="text-right tabular-nums">{fmt(c.policyRate, 2, "%")}</td>
                      <td className="text-right tabular-nums">{fmt(c.stress, 2)}</td>
                      <td className="px-2 text-slate-500">{c.month ?? "no call"}{c.stale ? " · stale" : ""}{c.missing.length ? ` · missing ${c.missing.join(", ")}` : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detail && (
              <div className="card p-4" data-testid="country-regime-detail">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-800">{detail.name}: growth-inflation calls, last five years</h3>
                  <Link href={{ pathname: "/world", query: { country: detail.iso3 } }} className="text-xs text-sky-700 underline">Country page</Link>
                </div>
                <div className="mt-2 flex h-6 w-full overflow-hidden rounded" role="img" aria-label={`Monthly growth-inflation calls for ${detail.name}`}>
                  {detail.history.map((h) => <div key={h.month} title={`${h.month}: ${regimeLabel(h.quadrant)}`} style={{ flex: 1, background: REGIME_COLORS[h.quadrant] ?? "#e5e7eb" }} />)}
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-slate-500"><span>{detail.history[0]?.month}</span><span>{detail.history[detail.history.length - 1]?.month}</span></div>
              </div>
            )}
          </>
        )}
      </section>

      <ResearchAsk examples={[
        "What evidence contradicts the current U.S. regime classification?",
        "How does an inflationary Hawk regime differ from a deflationary Hawk regime?",
        "How long have stagflation spells usually lasted in the U.S. history on file?"
      ]} />
      <Sources datasets={[...(us.state === "done" ? us.data.datasets ?? [] : []), ...(cs.state === "done" ? cs.data.datasets ?? [] : [])]} />
    </main>
  );
}
