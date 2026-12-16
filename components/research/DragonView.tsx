"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PortfolioRun } from "../../lib/server/research";
import type { SimResult } from "../../lib/research/simulate";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import { AFFILIATION, fmt, regimeLabel, ResearchNav, signed, Sources, useJson } from "./common";

type DragonResponse = PortfolioRun & { docs: Record<string, { name: string; purpose: string; exposure: string; benchmarks: string; costs: string; risks: string; proxyQuality: string }> };

const SLEEVES = ["equity", "treasury", "long_vol", "trend", "gold", "cash"] as const;
const SLEEVE_LABEL: Record<string, string> = { equity: "U.S. equities", treasury: "Treasuries", long_vol: "Long volatility", trend: "Commodity trend", gold: "Gold", cash: "Cash (bills)" };
const LINE_COLORS = ["#d1495b", "#257de0", "#2a9d8f", "#e9a03b", "#7b5ea7", "#64748b", "#0f766e", "#b45309", "#9333ea", "#334155", "#be185d"];

/** Every n-th point, so long monthly series stay light in the browser. */
const thin = <T,>(xs: T[], max = 400) => (xs.length <= max ? xs : xs.filter((_, i) => i % Math.ceil(xs.length / max) === 0 || i === xs.length - 1));

export default function DragonView() {
  const [trend, setTrend] = useState<"aqr" | "synthetic">("aqr");
  const base = useJson<DragonResponse>(`/api/dragon${trend === "synthetic" ? "?trend=synthetic" : ""}`);
  const [custom, setCustom] = useState<PortfolioRun | null>(null);
  const data = base.state === "done" && base.data.status === "ok" ? base.data : null;
  const run = custom ?? data;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="dragon-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360 · Portfolio research</div>
          <h1 className="text-2xl font-semibold text-slate-900">Dragon-inspired portfolio lab</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            A research tool for the idea, published by Artemis Capital Management, that a portfolio built to survive both deflationary and inflationary regimes can compound better over a century than one built for a single regime. Every result here is a simulation on historical data.
          </p>
        </div>
        <ResearchNav current="/dragon" />
      </header>
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900" data-testid="dragon-disclaimer">{AFFILIATION} Not investment advice.</div>

      {data && <Education data={data} />}

      <section className="card space-y-2 p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <h2 className="section-title">Benchmarks over the same months and costs</h2>
          <label className="text-xs">Trend sleeve{" "}
            <select value={trend} onChange={(e) => { setTrend(e.target.value as "aqr" | "synthetic"); setCustom(null); }} className="rounded border border-slate-300 px-1 py-0.5" data-testid="trend-source">
              <option value="aqr">AQR time-series momentum, commodities (observed research index, from 1985)</option>
              <option value="synthetic">Synthetic spot-price trend model (from the 1960s)</option>
            </select>
          </label>
          {custom && <button type="button" className="text-xs underline" onClick={() => setCustom(null)}>Back to the reference run</button>}
        </div>
        {base.state === "loading" && <div className="text-sm text-slate-500">Running the backtests…</div>}
        {(base.state === "failed" || (base.state === "done" && !data)) && <EmptyState title="No sleeve history on file">Run <code>m360 ingest history</code> to load equity, bond, volatility, trend and gold histories.</EmptyState>}
        {run && <Results run={run} />}
      </section>

      {data && <Builder onResult={setCustom} trend={trend} />}
      {data && <Simulator trend={trend} />}
      <Sources datasets={data?.datasets ?? []} />
    </main>
  );
}

function Education({ data }: { data: DragonResponse }) {
  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <div className="card p-4 text-sm text-slate-700">
        <div className="flex items-center gap-2"><h2 className="section-title">Published reference allocation</h2><InfoStateBadge state="observed" /></div>
        <ul className="mt-2 space-y-1" data-testid="reference-weights">
          {Object.entries(data.reference.weights).map(([k, v]) => (
            <li key={k} className="flex items-center gap-2">
              <span className="w-32">{SLEEVE_LABEL[k]}</span>
              <span className="h-3 rounded bg-slate-700" style={{ width: `${v * 3}px` }} />
              <span className="tabular-nums">{v}%</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-slate-500">{data.reference.source} {data.reference.note}</p>
      </div>
      <div className="card p-4 text-sm text-slate-700 lg:col-span-2">
        <h2 className="section-title">Sleeves: what each one is here</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2" data-testid="sleeve-docs">
          {data.sleeves.filter((s) => s.id !== "cash").map((s) => (
            <details key={s.id} className="rounded border border-slate-200 p-2 text-xs">
              <summary className="cursor-pointer font-medium text-slate-800">
                {s.label} <span className={`ml-1 rounded px-1 ${s.provenance === "synthetic" ? "bg-amber-100 text-amber-800" : s.provenance === "derived" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"}`}>{s.provenance}</span>{" "}
                <span className="text-slate-500">{s.first} to {s.last}</span>
              </summary>
              {s.doc && (
                <dl className="mt-1 space-y-0.5">
                  <div><dt className="inline font-semibold">Purpose: </dt><dd className="inline">{s.doc.purpose}</dd></div>
                  <div><dt className="inline font-semibold">Exposure: </dt><dd className="inline">{s.doc.exposure}</dd></div>
                  <div><dt className="inline font-semibold">Data: </dt><dd className="inline">{s.doc.benchmarks}</dd></div>
                  <div><dt className="inline font-semibold">Costs: </dt><dd className="inline">{s.doc.costs}</dd></div>
                  <div><dt className="inline font-semibold">Risks: </dt><dd className="inline">{s.doc.risks}</dd></div>
                  <div><dt className="inline font-semibold">Proxy quality: </dt><dd className="inline">{s.doc.proxyQuality}</dd></div>
                </dl>
              )}
              <p className="mt-1 text-slate-600">{s.method}</p>
              {s.limitations.length > 0 && <ul className="mt-1 list-disc pl-4 text-slate-500">{s.limitations.map((l) => <li key={l}>{l}</li>)}</ul>}
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Results({ run }: { run: PortfolioRun }) {
  const [show, setShow] = useState<string[]>(["user", "dragon", "dragon_vt", "equity", "sixty_forty", "permanent"]);
  const visible = run.results.filter((r) => show.includes(r.spec.id));
  const wealth = useMemo(() => {
    const months = run.results[0]?.months ?? [];
    return thin(months.map((m) => Object.fromEntries([["month", m], ...visible.map((r) => [r.spec.id, r.months.indexOf(m) >= 0 ? r.realWealth[r.months.indexOf(m)] : null])])));
  }, [run, visible]);
  const dd = useMemo(() => {
    const months = run.results[0]?.months ?? [];
    return thin(months.map((m) => Object.fromEntries([["month", m], ...visible.map((r) => [r.spec.id, r.months.indexOf(m) >= 0 ? r.drawdown[r.months.indexOf(m)] : null])])));
  }, [run, visible]);
  const corr = useMemo(() => thin(run.correlations.months.map((m, i) => ({ month: m, treasury: run.correlations.equityTreasury[i], long_vol: run.correlations.equityLongVol[i], trend: run.correlations.equityTrend[i], gold: run.correlations.equityGold[i] }))), [run]);
  if (run.status !== "ok") return <div className="text-sm text-rose-700">{run.error ?? "No result."}</div>;
  const color = (id: string) => LINE_COLORS[run.results.findIndex((r) => r.spec.id === id) % LINE_COLORS.length];
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-600">{run.window?.start} to {run.window?.end}. Trading costs {run.costs.tradingBps} bp per unit of turnover; borrowing at the bill rate plus {run.costs.financingSpreadBps} bp a year on leverage.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs" data-testid="benchmark-table">
          <thead className="text-slate-500">
            <tr>
              <th className="text-left">Show</th><th className="text-left">Portfolio</th><th className="text-left">Kind</th>
              <th className="text-right">CAGR</th><th className="text-right">Real CAGR</th><th className="text-right">Vol</th><th className="text-right">Sharpe</th><th className="text-right">Sortino</th>
              <th className="text-right">Max DD</th><th className="text-right">Worst 12m</th><th className="text-right">ES 5%</th><th className="text-right">Longest underwater</th><th className="text-right">Avg leverage</th><th className="text-right">Turnover/yr</th>
            </tr>
          </thead>
          <tbody>
            {run.results.map((r) => (
              <tr key={r.spec.id} className="border-t border-slate-100" data-portfolio={r.spec.id}>
                <td><input type="checkbox" aria-label={`Show ${r.spec.label}`} checked={show.includes(r.spec.id)} onChange={(e) => setShow(e.target.checked ? [...show, r.spec.id] : show.filter((x) => x !== r.spec.id))} /></td>
                <td className="py-0.5"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: color(r.spec.id) }} />{r.spec.label}</td>
                <td className="text-slate-500">{r.spec.kind}</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.cagr, 2)}%</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.realCagr, 2)}%</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.volatility)}%</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.sharpe, 2)}</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.sortino, 2)}</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.maxDrawdown)}%</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.worst12m)}%</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.expectedShortfall5, 2)}%</td>
                <td className="text-right tabular-nums">{r.metrics.longestUnderwaterMonths} mo</td>
                <td className={`text-right tabular-nums ${r.metrics.averageLeverage > 1.01 ? "font-semibold text-amber-700" : ""}`}>{r.metrics.averageLeverage.toFixed(2)}×</td>
                <td className="text-right tabular-nums">{fmt(r.metrics.averageTurnover * 100, 0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div data-testid="wealth-chart">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">Real wealth of $1 (log scale) <InfoStateBadge state="hypothetical" /></div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={wealth}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} minTickGap={40} />
              <YAxis scale="log" domain={["auto", "auto"]} tick={{ fontSize: 10 }} allowDataOverflow />
              <Tooltip formatter={(v: number) => (typeof v === "number" ? v.toFixed(2) : v)} />
              {visible.map((r) => <Line key={r.spec.id} dataKey={r.spec.id} name={r.spec.label} stroke={color(r.spec.id)} dot={false} strokeWidth={1.3} isAnimationActive={false} connectNulls />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div data-testid="drawdown-chart">
          <div className="text-xs font-semibold text-slate-700">Drawdown from the previous peak (%)</div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={dd}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v: number) => (typeof v === "number" ? `${v.toFixed(1)}%` : v)} />
              {visible.map((r) => <Line key={r.spec.id} dataKey={r.spec.id} name={r.spec.label} stroke={color(r.spec.id)} dot={false} strokeWidth={1.2} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div data-testid="rolling-correlations">
          <div className="text-xs font-semibold text-slate-700">36-month correlation of each sleeve with U.S. equities</div>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={corr}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} minTickGap={40} />
              <YAxis domain={[-1, 1]} tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v: number) => (typeof v === "number" ? v.toFixed(2) : v)} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {(["treasury", "long_vol", "trend", "gold"] as const).map((k, i) => <Line key={k} dataKey={k} name={SLEEVE_LABEL[k]} stroke={LINE_COLORS[i + 1]} dot={false} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div data-testid="returns-by-regime">
          <div className="text-xs font-semibold text-slate-700">Sleeve returns by growth-inflation regime (% a year, known at the time)</div>
          <table className="mt-1 w-full text-xs">
            <thead className="text-slate-500"><tr><th className="text-left">Regime</th><th className="text-right">Months</th>{Object.keys(run.byRegime[0]?.annualized ?? {}).map((k) => <th key={k} className="pl-3 text-right">{SLEEVE_LABEL[k] ?? k}</th>)}</tr></thead>
            <tbody>{run.byRegime.map((g) => (
              <tr key={g.regime} className="border-t border-slate-100">
                <td>{regimeLabel(g.regime)}</td><td className="text-right">{g.months}</td>
                {Object.entries(g.annualized).map(([k, v]) => <td key={k} className={`pl-3 text-right tabular-nums ${v !== null && v < 0 ? "text-rose-700" : ""}`}>{fmt(v)}</td>)}
              </tr>
            ))}</tbody>
          </table>
          <p className="mt-1 text-[11px] text-slate-500">Fewer than 12 months shows n/a. Regimes use a one-month publication delay.</p>
        </div>
      </div>
      {run.marginal.length > 0 && (
        <div data-testid="marginal-contributions">
          <div className="text-xs font-semibold text-slate-700">Marginal sleeve contribution: {run.results.find((r) => r.spec.kind === "user")?.spec.label ?? "Dragon-inspired"} minus the same portfolio without that sleeve (rest scaled up)</div>
          <table className="mt-1 w-full text-xs">
            <thead className="text-slate-500"><tr><th className="text-left">Sleeve</th><th className="text-right">CAGR</th><th className="text-right">Real CAGR</th><th className="text-right">Volatility reduced</th><th className="text-right">Max DD</th><th className="text-right">Worst 12m</th><th className="text-right">Sharpe</th></tr></thead>
            <tbody>{run.marginal.map((m) => (
              <tr key={m.sleeve} className="border-t border-slate-100">
                <td>{SLEEVE_LABEL[m.sleeve] ?? m.sleeve}</td><td className="text-right tabular-nums">{signed(m.cagr, 2)}</td><td className="text-right tabular-nums">{signed(m.realCagr, 2)}</td>
                <td className="text-right tabular-nums">{signed(m.volatility, 2)}</td><td className="text-right tabular-nums">{signed(m.maxDrawdown, 1)}</td><td className="text-right tabular-nums">{signed(m.worst12m, 1)}</td><td className="text-right tabular-nums">{signed(m.sharpe, 2)}</td>
              </tr>
            ))}</tbody>
          </table>
          <p className="mt-1 text-[11px] text-slate-500">Positive = the sleeve helped on that measure (for drawdowns, a shallower fall). This is our own metric; it is not Artemis&apos;s CWARP, whose exact definition we have not verified.</p>
        </div>
      )}
      <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-slate-500" data-testid="backtest-warnings">{run.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
    </div>
  );
}

function Builder({ onResult, trend }: { onResult: (r: PortfolioRun) => void; trend: "aqr" | "synthetic" }) {
  const [w, setW] = useState<Record<string, number>>({ equity: 24, treasury: 18, long_vol: 21, trend: 18, gold: 19, cash: 0 });
  const [rebalance, setRebalance] = useState("monthly");
  const [volTarget, setVolTarget] = useState("");
  const [tradingBps, setTradingBps] = useState(10);
  const [moneyness, setMoneyness] = useState(0.95);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/portfolio/backtest", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          weights: Object.fromEntries(Object.entries(w).filter(([, v]) => v > 0)), rebalance, volTarget: volTarget ? Number(volTarget) : undefined,
          costs: { tradingBps, financingSpreadBps: 50 }, sleeves: { trend, putMoneyness: moneyness },
          benchmarks: ["dragon", "dragon_vt", "equity", "sixty_forty", "permanent", "equal", "risk_parity", "min_variance", "max_div", "regime_tilt"]
        })
      });
      const data = await res.json();
      if (!res.ok || data.status !== "ok") setError(data.error ?? data.issues?.join("; ") ?? "The backtest failed.");
      else onResult(data);
    } catch {
      setError("The backtest failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card space-y-3 p-4" data-testid="portfolio-builder">
      <div className="flex items-center gap-2"><h2 className="section-title">Test your own hypothetical allocation</h2><InfoStateBadge state="hypothetical" /></div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {SLEEVES.map((s) => (
          <label key={s} className="text-xs text-slate-700">{SLEEVE_LABEL[s]}
            <input type="number" min={0} max={100} value={w[s]} onChange={(e) => setW({ ...w, [s]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="mt-0.5 block w-full rounded border border-slate-300 px-2 py-1" data-testid={`weight-${s}`} />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 text-xs">
        <span className={total === 100 ? "text-slate-600" : "font-semibold text-rose-700"}>Total {total}%</span>
        <label>Rebalance <select value={rebalance} onChange={(e) => setRebalance(e.target.value)} className="rounded border border-slate-300 px-1 py-0.5">{["monthly", "quarterly", "annual", "none"].map((r) => <option key={r}>{r}</option>)}</select></label>
        <label>Volatility target % (blank = none, leverage up to 2×) <input type="number" min={2} max={30} value={volTarget} onChange={(e) => setVolTarget(e.target.value)} className="w-16 rounded border border-slate-300 px-1 py-0.5" /></label>
        <label>Trading cost bp <input type="number" min={0} max={500} value={tradingBps} onChange={(e) => setTradingBps(Number(e.target.value) || 0)} className="w-16 rounded border border-slate-300 px-1 py-0.5" /></label>
        <label>Long-vol put strike (share of spot) <input type="number" step={0.01} min={0.8} max={1} value={moneyness} onChange={(e) => setMoneyness(Number(e.target.value))} className="w-16 rounded border border-slate-300 px-1 py-0.5" /></label>
        <button type="button" disabled={busy || total !== 100} onClick={submit} className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white disabled:opacity-40" data-testid="run-backtest">{busy ? "Running…" : "Run backtest"}</button>
      </div>
      {error && <div className="text-xs text-rose-700" role="alert">{error}</div>}
      <p className="text-[11px] text-slate-500">Your portfolio appears at the top of the table above, beside every benchmark over the same months. Weights are capital shares and must total 100%.</p>
    </section>
  );
}

function Simulator({ trend }: { trend: "aqr" | "synthetic" }) {
  const [years, setYears] = useState(30);
  const [method, setMethod] = useState<"block" | "regime" | "student_t">("block");
  const [withdrawal, setWithdrawal] = useState(4);
  const [seed, setSeed] = useState(1);
  const [weights, setWeights] = useState<"dragon" | "sixty_forty" | "equity">("dragon");
  const [result, setResult] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const W = { dragon: { equity: 24, treasury: 18, long_vol: 21, trend: 18, gold: 19 }, sixty_forty: { equity: 60, treasury: 40 }, equity: { equity: 100 } }[weights];
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/portfolio/simulate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ weights: W, years, paths: 1000, method, blockMonths: 12, seed, withdrawalPct: withdrawal, sleeves: { trend } }) });
      const data = await res.json();
      if (!res.ok || !data.main) setError(data.error ?? "The simulation failed.");
      else setResult(data);
    } catch {
      setError("The simulation failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card space-y-3 p-4" data-testid="resilience-simulator">
      <div className="flex items-center gap-2"><h2 className="section-title">Long-horizon resilience simulator</h2><InfoStateBadge state="hypothetical" /></div>
      <div className="flex flex-wrap items-end gap-3 text-xs">
        <label>Portfolio <select value={weights} onChange={(e) => setWeights(e.target.value as typeof weights)} className="rounded border border-slate-300 px-1 py-0.5"><option value="dragon">Dragon reference weights</option><option value="sixty_forty">60/40</option><option value="equity">100% equities</option></select></label>
        <label>Years <input type="number" min={1} max={100} value={years} onChange={(e) => setYears(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} className="w-16 rounded border border-slate-300 px-1 py-0.5" /></label>
        <label>Method <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className="rounded border border-slate-300 px-1 py-0.5"><option value="block">Block bootstrap (12-month blocks)</option><option value="regime">Regime-switching bootstrap</option><option value="student_t">Fat-tailed (Student-t) model</option></select></label>
        <label>Real withdrawal % of start a year <input type="number" min={0} max={50} step={0.5} value={withdrawal} onChange={(e) => setWithdrawal(Number(e.target.value) || 0)} className="w-16 rounded border border-slate-300 px-1 py-0.5" /></label>
        <label>Seed <input type="number" min={0} value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} className="w-20 rounded border border-slate-300 px-1 py-0.5" /></label>
        <button type="button" disabled={busy} onClick={submit} className="rounded bg-slate-900 px-3 py-1.5 font-medium text-white disabled:opacity-40" data-testid="run-simulation">{busy ? "Simulating…" : "Simulate 1,000 paths"}</button>
      </div>
      {error && <div className="text-xs text-rose-700" role="alert">{error}</div>}
      {result && (
        <div className="grid gap-4 lg:grid-cols-2" data-testid="simulation-result">
          <div>
            <div className="text-xs font-semibold text-slate-700">Real wealth per $1 invested: 5th, 50th and 95th percentile paths</div>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={result.main.fan}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="year" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v: number) => v.toFixed(2)} />
                <Area dataKey="p95" stroke="#2a9d8f" fill="#2a9d8f" fillOpacity={0.15} isAnimationActive={false} name="95th" />
                <Area dataKey="p50" stroke="#257de0" fill="#257de0" fillOpacity={0.15} isAnimationActive={false} name="Median" />
                <Area dataKey="p5" stroke="#d1495b" fill="#ffffff" fillOpacity={1} isAnimationActive={false} name="5th" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div>
            <table className="w-full text-xs">
              <thead className="text-slate-500"><tr><th className="text-left">Method</th><th className="text-right">Median end</th><th className="text-right">5th pct end</th><th className="text-right">Depleted</th><th className="text-right">Median max DD</th><th className="text-right">Median real CAGR</th></tr></thead>
              <tbody>{[result.main, ...result.alternatives].map((s, i) => (
                <tr key={`${s.method}-${s.blockMonths}-${i}`} className={`border-t border-slate-100 ${i === 0 ? "font-semibold" : ""}`}>
                  <td>{s.method === "block" ? `Block ${s.blockMonths}m` : s.method === "regime" ? "Regime bootstrap" : "Student-t"}</td>
                  <td className="text-right tabular-nums">{s.terminalReal.p50.toFixed(2)}</td><td className="text-right tabular-nums">{s.terminalReal.p5.toFixed(2)}</td>
                  <td className="text-right tabular-nums">{fmt(s.depletionProbability * 100)}%</td><td className="text-right tabular-nums">{fmt(s.maxDrawdown.p50)}%</td><td className="text-right tabular-nums">{fmt(s.realCagrMedian, 2)}%</td>
                </tr>
              ))}</tbody>
            </table>
            <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-slate-500">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            <p className="mt-1 text-[11px] text-slate-500">Built from {result.historyMonths} months of joint history. The spread across methods is part of the answer: the future can differ from every resampled past.</p>
          </div>
        </div>
      )}
    </section>
  );
}
