"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { BreadthLine, CyclePoint, PolicyRow, QUADRANTS, WorldSummary } from "../lib/overview";
import { formatIndicator, formatWorldPeriod } from "../lib/world";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; data: WorldSummary };
const BLUE = "#257de0";
const LIMIT = 6; // points beyond this many percentage points from usual are drawn at the edge
const clamp = (v: number) => Math.max(-LIMIT, Math.min(LIMIT, v));
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}`;
const pct = (v: number | null) => (v == null ? "not on file" : `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`);

function BreadthCard({ line }: { line: BreadthLine }) {
  const last = line.points[line.points.length - 1];
  const yearAgo = line.points[line.points.length - 1 - (line.frequency === "monthly" ? 12 : 4)];
  return (
    <div className="rounded-lg border border-slate-200 p-3" data-testid={`breadth-${line.id}`}>
      <div className="text-xs font-medium text-slate-700">{line.label}</div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-xl font-semibold text-slate-900">{last.value.toFixed(0)}%</span>
        <span className="text-[11px] text-slate-500">
          of {last.count} economies, {formatWorldPeriod(last.period, line.frequency)}{yearAgo ? ` · ${yearAgo.value.toFixed(0)}% a year earlier` : ""}
        </span>
      </div>
      <ResponsiveContainer width="100%" height={90}>
        <LineChart data={line.points} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 10, fill: "#64748b" }} tickLine={false} axisLine={false} width={34} />
          <XAxis dataKey="period" tickFormatter={(p) => String(p).slice(0, 4)} tick={{ fontSize: 10, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} minTickGap={40} />
          <ReferenceLine y={50} stroke="#cbd5e1" />
          <Tooltip
            formatter={(value, _name, item) => [`${Number(value).toFixed(0)}% of ${(item.payload as { count: number }).count} economies`, "Share"]}
            labelFormatter={(p) => formatWorldPeriod(String(p), line.frequency)}
            contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }}
          />
          <Line dataKey="value" stroke={BLUE} strokeWidth={1.75} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
      <div className="text-[11px] text-slate-500">{line.detail}</div>
    </div>
  );
}

function CycleMap({ points, year }: { points: CyclePoint[]; year: number }) {
  const [showTable, setShowTable] = useState(false);
  const [region, setRegion] = useState("");
  const regions = useMemo(() => [...new Set(points.map((p) => p.region).filter((r): r is string => Boolean(r)))].sort(), [points]);
  const shown = points.filter((p) => !region || p.region === region);
  const data = shown.map((p) => ({ ...p, x: clamp(p.growthGap), y: clamp(p.inflationGap) }));
  const beyond = shown.filter((p) => Math.abs(p.growthGap) > LIMIT || Math.abs(p.inflationGap) > LIMIT).length;
  return (
    <section className="card p-4" data-testid="cycle-map">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="section-title">Where each economy stands against its own past, {year}</h2>
            <InfoStateBadge state="derived" />
          </div>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            Each dot is one economy: across, how much faster or slower it is growing than its average over the ten years before; up, how much higher or lower its
            inflation is. Figures for {year} are the IMF&apos;s projections; the comparison is calculated here.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 text-xs print:hidden">
          <label className="font-medium text-slate-600">
            Region
            <select data-testid="cycle-region" value={region} onChange={(e) => setRegion(e.target.value)} className="mt-1 block w-56 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
              <option value="">All regions</option>
              {regions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <button type="button" aria-pressed={showTable} onClick={() => setShowTable((s) => !s)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
            {showTable ? "Show chart" : "Show table"}
          </button>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="cycle-counts">
        {QUADRANTS.map((q) => {
          const n = shown.filter(q.test).length;
          return (
            <div key={q.id} className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-xl font-semibold text-slate-900">{n} <span className="text-xs font-normal text-slate-500">of {shown.length}</span></div>
              <div className="text-xs text-slate-700">{q.label}</div>
            </div>
          );
        })}
      </div>
      {!showTable ? (
        <div className="mt-3">
          <div className="text-[11px] font-medium text-slate-600">Inflation against its own ten-year average, percentage points</div>
          <ResponsiveContainer width="100%" height={380}>
            <ScatterChart margin={{ top: 8, right: 16, bottom: 28, left: 0 }}>
              <CartesianGrid stroke="#e2e8f0" />
              <XAxis type="number" dataKey="x" domain={[-LIMIT, LIMIT]} ticks={[-6, -4, -2, 0, 2, 4, 6]} tickFormatter={signed} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#cbd5e1" }}
                label={{ value: "Growth against its own ten-year average, percentage points", position: "insideBottom", offset: -16, fontSize: 11, fill: "#475569" }} />
              <YAxis type="number" dataKey="y" domain={[-LIMIT, LIMIT]} ticks={[-6, -4, -2, 0, 2, 4, 6]} tickFormatter={signed} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} width={44} />
              <ZAxis range={[36, 36]} />
              <ReferenceLine x={0} stroke="#64748b" />
              <ReferenceLine y={0} stroke="#64748b" />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  const p = active ? (payload?.[0]?.payload as CyclePoint | undefined) : undefined;
                  return p ? (
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="text-slate-700">Growth {pct(p.growth)}, {signed(p.growthGap)} points against its average</div>
                      <div className="text-slate-700">Inflation {pct(p.inflation)}, {signed(p.inflationGap)} points against its average</div>
                    </div>
                  ) : null;
                }}
              />
              <Scatter data={data} fill={BLUE} fillOpacity={0.5} stroke="#ffffff" strokeWidth={0.5} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
          <div className="text-[11px] text-slate-500">
            Right of the centre line is faster growth than usual; above it is higher inflation than usual.
            {beyond > 0 && ` ${beyond} economies more than ${LIMIT} points from their average are drawn at the edge; the table has their figures.`}
          </div>
        </div>
      ) : (
        <div className="mt-3 max-h-[380px] overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs" data-testid="cycle-table">
            <thead className="sticky top-0 bg-slate-50 text-slate-500">
              <tr><th className="px-3 py-2">Economy</th><th className="px-3 py-2 text-right">Growth</th><th className="px-3 py-2 text-right">Against its average</th><th className="px-3 py-2 text-right">Inflation</th><th className="px-3 py-2 text-right">Against its average</th></tr>
            </thead>
            <tbody>
              {[...shown].sort((a, b) => b.growthGap - a.growthGap).map((p) => (
                <tr key={p.iso3} className="border-t border-slate-100">
                  <td className="px-3 py-1.5"><Link href={{ pathname: "/world", query: { country: p.iso3 } }} className="font-medium text-slate-900 underline-offset-2 hover:underline">{p.name}</Link></td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(p.growth)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{signed(p.growthGap)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(p.inflation)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{signed(p.inflationGap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const STANCE: Record<PolicyRow["stance"], string> = { raising: "▲ Raising", cutting: "▼ Cutting", "on hold": "On hold" };
const move = (v: number) => `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}`;

/** Every central bank on file: its rate, its latest move and what it did over the past twelve months. */
function PolicyTracker({ rows }: { rows: PolicyRow[] }) {
  const [stance, setStance] = useState<"" | PolicyRow["stance"]>("");
  const count = (s: PolicyRow["stance"]) => rows.filter((r) => r.stance === s).length;
  const shown = rows.filter((r) => !stance || r.stance === stance);
  return (
    <section className="card p-4" data-testid="policy-tracker">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="section-title">Central banks</h2>
            <InfoStateBadge state="derived" />
          </div>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            <span data-testid="policy-counts">{count("raising")} raising, {count("cutting")} cutting, {count("on hold")} on hold.</span>{" "}
            A bank counts as raising or cutting if its most recent move was within the past six months. Worked out here from month-end rates published by the BIS,
            so two moves in one month show as one and the exact meeting date is not on file.
          </p>
        </div>
        <label className="text-xs font-medium text-slate-600 print:hidden">
          Show
          <select data-testid="policy-stance" value={stance} onChange={(e) => setStance(e.target.value as "" | PolicyRow["stance"])} className="mt-1 block w-40 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
            <option value="">All central banks</option>
            <option value="raising">Raising</option>
            <option value="cutting">Cutting</option>
            <option value="on hold">On hold</option>
          </select>
        </label>
      </div>
      <div className="mt-2 max-h-[420px] overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs" data-testid="policy-table">
          <thead className="sticky top-0 bg-slate-50 text-slate-500">
            <tr><th className="px-3 py-2">Economy</th><th className="px-3 py-2 text-right">Policy rate</th><th className="px-3 py-2">Direction</th><th className="px-3 py-2">Latest move</th><th className="px-3 py-2 text-right">Past 12 months, points</th><th className="px-3 py-2">Months with a move</th></tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.iso3} className="border-t border-slate-100">
                <td className="px-3 py-1.5"><Link href={{ pathname: "/world", query: { country: r.iso3, indicator: "policy_rate" } }} className="font-medium text-slate-900 underline-offset-2 hover:underline">{r.name}</Link></td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.rate.toFixed(2)}% <span className="text-slate-500">{formatWorldPeriod(r.period, "monthly")}</span></td>
                <td className="px-3 py-1.5 text-slate-800">{STANCE[r.stance]}</td>
                <td className="px-3 py-1.5 tabular-nums text-slate-700">{r.lastMove ? `${move(r.lastMove.change)} points, ${formatWorldPeriod(r.lastMove.period, "monthly")}` : <span className="text-slate-500">none on file</span>}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.yearChange == null ? "" : r.yearChange === 0 ? "0.00" : move(r.yearChange)}</td>
                <td className="px-3 py-1.5 text-slate-700">{r.rises + r.cuts === 0 ? "none" : [r.rises ? `${r.rises} up` : "", r.cuts ? `${r.cuts} down` : ""].filter(Boolean).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function OverviewView() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let cancelled = false;
    fetch("/api/world/summary")
      .then(async (res) => {
        const data = (await res.json()) as WorldSummary;
        if (!cancelled) setLoad(res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, []);
  const data = load.state === "done" ? load.data : null;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="overview-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">Global dashboard</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            The state of the world economy on one page: the headline numbers, how widespread each development is, each region, and every economy against its own past.
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm print:hidden">
          <Link href="/brief" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Written brief</Link>
          <Link href="/world" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">World view</Link>
          <Link href="/links" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Connections</Link>
          <Link href="/risk" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Pressure points</Link>
          <Link href="/scenarios" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">What-if scenarios</Link>
          <Link href="/regimes" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Economic regimes</Link>
          <Link href="/dragon" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Portfolio lab</Link>
          <Link href="/data" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Data and coverage</Link>
          <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Print or save as PDF</button>
        </nav>
      </header>

      {load.state === "loading" && <div className="text-sm text-slate-500">Loading…</div>}
      {load.state === "failed" && <EmptyState title="The dashboard could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState>}
      {data?.status === "not_connected" && <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest global</code> (see README).</EmptyState>}
      {data?.status === "no_data" && <EmptyState title="No country data loaded yet">Run <code>m360 ingest global</code> (see README).</EmptyState>}

      {data?.status === "ok" && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="overview-headlines">
            {data.headlines.map((h) => {
              const diff = h.previous ? h.value - h.previous.value : null;
              const body = (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-slate-600">{h.label}</div>
                    <InfoStateBadge state={h.state} className="scale-90" />
                  </div>
                  <div className="mt-1 text-2xl font-semibold text-slate-900">{formatIndicator(h.format, h.value)}</div>
                  <div className="text-[11px] text-slate-500">
                    {formatWorldPeriod(h.period, h.frequency)}
                    {h.previous && diff != null && ` · ${formatIndicator(h.format, h.previous.value)} ${h.previous.label} (${diff > 0 ? "up" : diff < 0 ? "down" : "unchanged"})`}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{h.note}</div>
                </>
              );
              return h.indicator ? (
                <Link key={h.id} href={{ pathname: "/world", query: { indicator: h.indicator } }} className="card block p-4 hover:border-slate-400" title="Open this indicator in the world view">{body}</Link>
              ) : (
                <div key={h.id} className="card p-4">{body}</div>
              );
            })}
          </section>

          {data.breadth.length > 0 && (
            <section className="card p-4" data-testid="overview-breadth">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">How widespread is it?</h2>
                <InfoStateBadge state="derived" />
              </div>
              <p className="mt-1 max-w-3xl text-xs text-slate-600">
                The share of reporting economies where each statement is true, month by month. A move in one large country does not show here; a move in most of them does.
                Every economy counts once, whatever its size. Calculated here from published figures.
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {data.breadth.map((b) => <BreadthCard key={b.id} line={b} />)}
              </div>
            </section>
          )}

          {data.regions.length > 0 && data.cycle.year && (
            <section className="card p-4" data-testid="overview-regions">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">By region, {data.cycle.year}</h2>
                <InfoStateBadge state="derived" />
              </div>
              <p className="mt-1 max-w-3xl text-xs text-slate-600">
                The middle value across each region&apos;s economies, so small and large countries count equally. Growth, inflation and unemployment are IMF projections for {data.cycle.year};
                the policy rate is the latest month and is shown only where at least three central banks are on file.
              </p>
              <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr><th className="px-3 py-2">Region</th><th className="px-3 py-2 text-right">Economies</th><th className="px-3 py-2 text-right">Growth</th><th className="px-3 py-2 text-right">Year before</th><th className="px-3 py-2">Share slowing</th><th className="px-3 py-2 text-right">Inflation</th><th className="px-3 py-2 text-right">Unemployment</th><th className="px-3 py-2 text-right">Policy rate</th></tr>
                  </thead>
                  <tbody>
                    {data.regions.map((r) => (
                      <tr key={r.region} className="border-t border-slate-100">
                        <td className="px-3 py-1.5 font-medium text-slate-900">{r.region}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{r.economies}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.growth)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{pct(r.growthBefore)}</td>
                        <td className="px-3 py-1.5">
                          {r.slowing == null ? "" : (
                            <div className="flex items-center gap-2">
                              <div className="h-2 w-24 rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full" style={{ width: `${r.slowing}%`, background: BLUE }} /></div>
                              <span className="tabular-nums text-slate-700">{r.slowing.toFixed(0)}%</span>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.inflation)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.unemployment)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{r.policyRate == null ? <span className="text-slate-500">too few on file</span> : `${r.policyRate.toFixed(2)}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {data.cycle.year && data.cycle.points.length > 0 && <CycleMap points={data.cycle.points} year={data.cycle.year} />}

          {data.policy.length > 0 && <PolicyTracker rows={data.policy} />}

          {data.changes.length > 0 && (
            <section className="card p-4" data-testid="overview-changes">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">What changed lately</h2>
                <InfoStateBadge state="derived" />
              </div>
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {data.changes.map((c, i) => (
                  <li key={i} className="py-1.5">
                    {c.countryIso3 ? <Link href={{ pathname: "/world", query: { country: c.countryIso3 } }} className="font-medium text-slate-900 underline-offset-2 hover:underline">{c.title}</Link> : <span className="font-medium text-slate-900">{c.title}</span>}
                    <div className="text-xs text-slate-600">{c.detail}</div>
                  </li>
                ))}
              </ul>
              <div className="mt-1 text-[11px] text-slate-500">Worked out from stored values; no commentary is added. The world view lists more.</div>
            </section>
          )}

          <div className="text-[11px] text-slate-500" data-testid="overview-sources">
            Sources: {data.datasets.map((d, i) => <span key={d.id}>{i > 0 && "; "}<a className="underline" href={d.sourceUrl} target="_blank" rel="noreferrer">{d.attribution}</a>, {d.name}{d.lastSuccess ? ` (refreshed ${d.lastSuccess.slice(0, 10)})` : ""}</span>)}.
          </div>
        </>
      )}
    </main>
  );
}
