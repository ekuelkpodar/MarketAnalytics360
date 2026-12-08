"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  FUEL_ASSUMPTIONS, FuelScenario, INPUT_ASSUMPTIONS, InputScenario, MARKET_ASSUMPTIONS, MarketScenario, ScenarioOptions, ScenarioSource
} from "../lib/scenarios";
import { SPILLOVER_ASSUMPTIONS } from "../lib/links";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load<T> = { state: "loading" } | { state: "failed" } | { state: "done"; data: T };

function useJson<T extends { status: string }>(url: string | null): Load<T> {
  const [load, setLoad] = useState<{ url: string | null; result: Load<T> }>({ url: null, result: { state: "loading" } });
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url)
      .then(async (res) => {
        const data = (await res.json()) as T;
        if (!cancelled) setLoad({ url, result: res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" } });
      })
      .catch(() => !cancelled && setLoad({ url, result: { state: "failed" } }));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return load.url === url ? load.result : { state: "loading" };
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumSignificantDigits: 3 });
const signedUsd = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${usd.format(Math.abs(v))}`;
const signedPct = (v: number, digits = 2) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(v).toFixed(digits)}%`;
const POSITIVE = "#257de0";
const NEGATIVE = "#d93a3b";

function Assumptions({ items, sources }: { items: string[]; sources: ScenarioSource[] }) {
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
      <div className="font-semibold text-slate-800">What this assumes</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">{items.map((a) => <li key={a}>{a}</li>)}</ul>
      {sources.length > 0 && (
        <div className="mt-2 text-[11px] text-slate-500">
          Built on: {sources.map((s, i) => (
            <span key={s.name}>{i > 0 && "; "}<a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.attribution}</a>, {s.name}{s.lastSuccess ? ` (refreshed ${s.lastSuccess.slice(0, 10)})` : ""}</span>
          ))}.
        </div>
      )}
    </div>
  );
}

function PercentInput({ label, value, onChange, testId }: { label: string; value: number; onChange: (v: number) => void; testId: string }) {
  return (
    <label className="text-xs font-medium text-slate-600">
      {label}
      <span className="mt-1 flex items-center gap-1">
        <input type="number" data-testid={testId} value={value} min={-100} max={300} step={5} onChange={(e) => onChange(Number(e.target.value))} className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums text-slate-900" />
        <span className="text-sm text-slate-600">%</span>
      </span>
    </label>
  );
}

/** A bar that grows right for a gain and left for a loss, from a shared zero line. */
function SignedBar({ value, max }: { value: number; max: number }) {
  const width = max ? (Math.abs(value) / max) * 50 : 0;
  return (
    <div className="relative h-2 w-full min-w-[8rem] rounded-full bg-slate-100" aria-hidden="true">
      <div className="absolute top-0 h-2 w-px bg-slate-400" style={{ left: "50%" }} />
      <div className="absolute top-0 h-2 rounded-full" style={{ width: `${width}%`, left: value >= 0 ? "50%" : `${50 - width}%`, background: value >= 0 ? POSITIVE : NEGATIVE }} />
    </div>
  );
}

const Problem = ({ load }: { load: Load<{ status: string }> }) => {
  if (load.state === "loading") return <div className="mt-3 text-xs text-slate-500">Working it out…</div>;
  if (load.state === "failed") return <div className="mt-3"><EmptyState title="The scenario could not be worked out">The data service returned an error. Nothing is shown in its place.</EmptyState></div>;
  if (load.data.status === "no_data") return <div className="mt-3"><EmptyState title="The data this needs is not loaded">Run the trade and input-output ingestion jobs (see README).</EmptyState></div>;
  return null;
};

function FuelCard() {
  const [pct, setPct] = useState(20);
  const [all, setAll] = useState(false);
  const load = useJson<FuelScenario>(`/api/scenarios?kind=fuel&pct=${pct}`);
  const rows = load.state === "done" ? load.data.rows.filter((r) => r.effectPctGdp != null) : [];
  const shown = all ? rows : [...rows.slice(0, 8), ...rows.slice(-8)];
  const max = Math.max(...rows.map((r) => Math.abs(r.effectPctGdp!)), 0);
  const missing = load.state === "done" ? load.data.rows.length - rows.length : 0;
  return (
    <section className="card p-4" data-testid="scenario-fuel">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title">If fuel prices change</h2>
        <InfoStateBadge state="hypothetical" />
      </div>
      <p className="mt-1 max-w-3xl text-xs text-slate-600">Who gains and who loses on their fuel trade if oil, gas and coal prices move, set against the size of each economy.</p>
      <div className="mt-3"><PercentInput label="Change in fuel prices" value={pct} onChange={setPct} testId="fuel-pct" /></div>
      <Problem load={load} />
      {rows.length > 0 && (
        <>
          <div className="mt-3 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs" data-testid="fuel-table">
              <thead className="bg-slate-50 text-slate-500">
                <tr><th className="px-3 py-2">Economy</th><th className="px-3 py-2 text-right">Fuel exports less imports</th><th className="px-3 py-2 text-right">Change in trade balance</th><th className="px-3 py-2 text-right">As a share of GDP</th><th className="px-3 py-2">Loss · gain</th><th className="px-3 py-2">Trade year</th></tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <tr key={r.iso3} className={!all && i === 8 ? "border-t-4 border-slate-200" : "border-t border-slate-100"}>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{r.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{signedUsd(r.netFuel)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{signedUsd(r.effectUsd)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{signedPct(r.effectPctGdp!)}</td>
                    <td className="px-3 py-1.5"><SignedBar value={r.effectPctGdp!} max={max} /></td>
                    <td className="px-3 py-1.5 text-slate-600">{r.year}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <button type="button" className="font-medium text-slate-600 underline-offset-2 hover:underline" onClick={() => setAll((a) => !a)}>
              {all ? "Show only the largest gains and losses" : `Show all ${rows.length} economies`}
            </button>
            {!all && <span>The eight largest gains, then the eight largest losses.</span>}
            {missing > 0 && <span>{missing} {missing === 1 ? "economy is" : "economies are"} left out because GDP for the trade year is not on file.</span>}
          </div>
        </>
      )}
      <Assumptions items={FUEL_ASSUMPTIONS} sources={load.state === "done" ? load.data.sources : []} />
    </section>
  );
}

function MarketCard({ options }: { options: ScenarioOptions | null }) {
  const [market, setMarket] = useState("USA");
  const [pct, setPct] = useState(10);
  const load = useJson<MarketScenario>(`/api/scenarios?kind=market&market=${market}&pct=${pct}`);
  const rows = load.state === "done" ? load.data.rows.filter((r) => r.lossPctGdp != null).slice(0, 20) : [];
  const max = Math.max(...rows.map((r) => r.lossPctGdp!), 0);
  const name = (load.state === "done" && load.data.market?.name) || market;
  return (
    <section className="card p-4" data-testid="scenario-market">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title">If a market buys less</h2>
        <InfoStateBadge state="hypothetical" />
      </div>
      <p className="mt-1 max-w-3xl text-xs text-slate-600">
        Which economies depend most on selling goods to one market, and what a fall in those sales would be worth. The dependence figures are observed; the loss is the what-if.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="text-xs font-medium text-slate-600">
          Market
          <select data-testid="market-select" value={market} onChange={(e) => setMarket(e.target.value)} className="mt-1 block w-64 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
            {(options?.markets.length ? options.markets : [{ iso3: "USA", name: "United States" }]).map((m) => <option key={m.iso3} value={m.iso3}>{m.name}</option>)}
          </select>
        </label>
        <PercentInput label="Fall in goods exports to it" value={pct} onChange={setPct} testId="market-pct" />
      </div>
      <Problem load={load} />
      {rows.length > 0 && (
        <div className="mt-3 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs" data-testid="market-table">
            <thead className="bg-slate-50 text-slate-500">
              <tr><th className="px-3 py-2">Exporter</th><th className="px-3 py-2 text-right">Goods sold to {name}</th><th className="px-3 py-2 text-right">Share of its exports</th><th className="px-3 py-2 text-right">Share of its GDP</th><th className="px-3 py-2 text-right">Sales lost</th><th className="px-3 py-2 text-right">As a share of GDP</th><th className="px-3 py-2">Size of loss</th><th className="px-3 py-2">Year</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.iso3} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 font-medium text-slate-900">{r.name}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{usd.format(r.exportsToMarket)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.shareOfExports != null ? `${r.shareOfExports.toFixed(1)}%` : "not on file"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.shareOfGdp!.toFixed(1)}%</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{usd.format(r.lossUsd)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.lossPctGdp!.toFixed(2)}%</td>
                  <td className="px-3 py-1.5"><div className="h-2 w-full min-w-[6rem] rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full" style={{ width: `${max ? (r.lossPctGdp! / max) * 100 : 0}%`, background: NEGATIVE }} /></div></td>
                  <td className="px-3 py-1.5 text-slate-600">{r.year}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <div className="mt-1 text-[11px] text-slate-500">The twenty economies with the largest loss relative to GDP, of {load.state === "done" ? load.data.rows.length : 0} that report exports to {name}.</div>}
      <Assumptions items={MARKET_ASSUMPTIONS} sources={load.state === "done" ? load.data.sources : []} />
      {load.state === "done" && load.data.spillover?.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-3" data-testid="scenario-spillover">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-800">One step further: when the losers buy less themselves</h3>
            <InfoStateBadge state="hypothetical" />
          </div>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            The economies above lose income, so they import less from everyone else. This ranks economies by that second-round loss, which can reach countries that sell little to {name} directly.
            It rests on a cruder assumption than the first round; read it as a direction, not a number.
          </p>
          <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs" data-testid="spillover-table">
              <thead className="bg-slate-50 text-slate-500">
                <tr><th className="px-3 py-2">Exporter</th><th className="px-3 py-2 text-right">First round, share of GDP</th><th className="px-3 py-2 text-right">Second round, sales lost</th><th className="px-3 py-2 text-right">Second round, share of GDP</th></tr>
              </thead>
              <tbody>
                {load.data.spillover.map((r) => (
                  <tr key={r.iso3} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 font-medium text-slate-900">{r.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.firstPctGdp == null ? "not on file" : `${r.firstPctGdp.toFixed(2)}%`}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{usd.format(r.secondUsd)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.secondPctGdp!.toFixed(3)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Assumptions items={SPILLOVER_ASSUMPTIONS} sources={[]} />
        </div>
      )}
    </section>
  );
}

function InputCard({ options }: { options: ScenarioOptions | null }) {
  const [product, setProduct] = useState("211000");
  const [pct, setPct] = useState(20);
  const load = useJson<InputScenario>(`/api/scenarios?kind=input&product=${product}&pct=${pct}`);
  const data = load.state === "done" && load.data.status === "ok" ? load.data : null;
  const max = Math.max(...(data?.rows.map((r) => Math.abs(r.total)) ?? []), 0);
  return (
    <section className="card p-4" data-testid="scenario-input">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title">If an input gets dearer</h2>
        <InfoStateBadge state="hypothetical" />
      </div>
      <p className="mt-1 max-w-3xl text-xs text-slate-600">
        Which U.S. industries would see their costs rise most if one product&apos;s price changed, counting what they buy directly and what reaches them through their suppliers.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="text-xs font-medium text-slate-600">
          Product
          <select data-testid="input-product" value={product} onChange={(e) => setProduct(e.target.value)} className="mt-1 block w-80 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
            {(options?.products.length ? options.products : [{ code: "211000", title: "Oil and gas extraction" }]).map((p) => <option key={p.code} value={p.code}>{p.title}</option>)}
          </select>
        </label>
        <PercentInput label="Change in its price" value={pct} onChange={setPct} testId="input-pct" />
      </div>
      <Problem load={load} />
      {data && (
        <>
          <div className="mt-3 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs" data-testid="input-table">
              <thead className="bg-slate-50 text-slate-500">
                <tr><th className="px-3 py-2">U.S. industry</th><th className="px-3 py-2 text-right">Bought directly</th><th className="px-3 py-2 text-right">Through suppliers</th><th className="px-3 py-2 text-right">Change in unit cost</th><th className="px-3 py-2">Size</th></tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.code} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 font-medium text-slate-900">{r.title}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{signedPct(r.direct)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{signedPct(r.total - r.direct)}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{signedPct(r.total)}</td>
                    <td className="px-3 py-1.5"><div className="h-2 w-full min-w-[6rem] rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full" style={{ width: `${max ? (Math.abs(r.total) / max) * 100 : 0}%`, background: r.total >= 0 ? NEGATIVE : POSITIVE }} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            The {data.rows.length} most exposed of {data.industries} industries, as a percent of each industry&apos;s output price, using the {data.year} structure of the U.S. economy.
            Publicly subsidised services that spend more on inputs than they earn are left out.
          </div>
        </>
      )}
      <Assumptions items={INPUT_ASSUMPTIONS} sources={load.state === "done" ? load.data.sources : []} />
    </section>
  );
}

export default function ScenariosView() {
  const options = useJson<ScenarioOptions>("/api/scenarios?kind=options");
  const notConnected = options.state === "done" && options.data.status === "not_connected";
  const data = options.state === "done" ? options.data : null;
  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="scenarios-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">What-if scenarios</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Simple arithmetic on observed trade and supply-chain figures. Each result shows where a shock would land first and roughly how hard, under the
            assumptions listed with it. None of these is a forecast.
          </p>
        </div>
        <nav className="flex gap-2 text-sm print:hidden">
          <Link href="/world" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">World view</Link>
          <Link href="/" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Industry console</Link>
        </nav>
      </header>
      {notConnected ? (
        <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and load trade and input-output data (see README).</EmptyState>
      ) : (
        <>
          <FuelCard />
          <MarketCard options={data} />
          <InputCard options={data} />
        </>
      )}
    </main>
  );
}
