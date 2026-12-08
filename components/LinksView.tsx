"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Concentration, ConcentrationRow, CountryLinks, DependenceRow, GlobalLinks, HIGH_CONCENTRATION, LinkSource, PartnerRow, TradeFlow } from "../lib/links";
import { EmptyState, InfoStateBadge } from "./common/InfoState";
import FlowMap, { Arc, drawable } from "./links/FlowMap";

type Load<T> = { state: "loading" } | { state: "failed" } | { state: "done"; data: T };
const COLOR: Record<TradeFlow, string> = { export: "#257de0", import: "#f47230" };

const usd = (v: number) => (v >= 1e12 ? `$${(v / 1e12).toFixed(2)} trillion` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)} billion` : `$${(v / 1e6).toFixed(0)} million`);
const quarter = (period: string) => `${["March", "June", "September", "December"][Math.floor((Number(period.slice(5, 7)) - 1) / 3)]} ${period.slice(0, 4)}`;
const pct = (v: number | null, digits = 0) => (v == null ? "not on file" : `${v.toFixed(digits)}%`);

function useJson<T>(url: string | null): Load<T> | null {
  const [load, setLoad] = useState<{ url: string; value: Load<T> } | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url)
      .then(async (res) => {
        const data = (await res.json()) as T & { status?: string };
        if (!cancelled) setLoad({ url, value: res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" } });
      })
      .catch(() => !cancelled && setLoad({ url, value: { state: "failed" } }));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return !url ? null : load?.url === url ? load.value : { state: "loading" };
}

function Sources({ list }: { list: LinkSource[] }) {
  return (
    <div className="mt-3 text-[11px] text-slate-500" data-testid="links-sources">
      Sources: {list.map((d, i) => <span key={d.name}>{i > 0 && "; "}<a className="underline" href={d.url} target="_blank" rel="noreferrer">{d.attribution}</a>, {d.name}{d.lastSuccess ? ` (refreshed ${d.lastSuccess.slice(0, 10)})` : ""}</span>)}.
      Trade is goods only, as declared by each reporting country; two countries&apos; figures for the same flow often differ.
    </div>
  );
}

function ConcentrationNote({ c, name, what }: { c: Concentration; name: string; what: string }) {
  if (c.hhi == null || !c.top || c.topThree == null) return null;
  return (
    <p className="mt-1 text-xs text-slate-700">
      The largest {what} takes {pct(c.top.share)} and the largest three {pct(c.topThree)}, across {c.partners} partners.
      {c.hhi >= HIGH_CONCENTRATION ? ` By the usual yardstick ${name}'s ${what}s are highly concentrated.` : ""}
    </p>
  );
}

function Partners({ title, rows, total, onSelect }: { title: string; rows: PartnerRow[]; total: number | null; onSelect: (iso3: string) => void }) {
  return (
    <div className="overflow-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">{title}</th><th className="px-3 py-2 text-right">Value</th><th className="px-3 py-2 text-right">Share of total</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.iso3} className="border-t border-slate-100">
              <td className="px-3 py-1.5"><button type="button" onClick={() => onSelect(r.iso3)} className="text-left font-medium text-slate-900 underline-offset-2 hover:underline">{r.name}</button>{!drawable(r.iso3) && <span className="ml-1 text-slate-400" title="Too small to draw on the map">(not on map)</span>}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{usd(r.value)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.share, 1)}</td>
            </tr>
          ))}
          {total != null && <tr className="border-t border-slate-200 bg-slate-50"><td className="px-3 py-1.5 font-medium text-slate-700">All partners</td><td className="px-3 py-1.5 text-right tabular-nums">{usd(total)}</td><td className="px-3 py-1.5 text-right">100%</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function Dependents({ title, lead, share, rows, showGdp, onSelect, testid }: { title: string; lead: string; share: string; rows: DependenceRow[]; showGdp: boolean; onSelect: (iso3: string) => void; testid: string }) {
  return (
    <div data-testid={testid}>
      <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      <p className="mt-0.5 text-xs text-slate-600">{lead}</p>
      {rows.length === 0 ? <p className="mt-2 text-xs text-slate-500">No reporting country lists it as a partner.</p> : (
        <div className="mt-2 max-h-[420px] overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Economy</th><th className="px-3 py-2">{share}</th><th className="px-3 py-2 text-right">Value</th>{showGdp && <th className="px-3 py-2 text-right">Share of its GDP</th>}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.iso3} className="border-t border-slate-100">
                  <td className="px-3 py-1.5"><button type="button" onClick={() => onSelect(r.iso3)} className="text-left font-medium text-slate-900 underline-offset-2 hover:underline">{r.name}</button> <span className="text-slate-400">{r.year}</span></td>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 rounded-full bg-slate-100" aria-hidden="true"><div className="h-2 rounded-full bg-slate-500" style={{ width: `${Math.min(100, r.shareOfTotal ?? 0)}%` }} /></div>
                      <span className="tabular-nums">{pct(r.shareOfTotal)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{usd(r.value)}</td>
                  {showGdp && <td className="px-3 py-1.5 text-right tabular-nums">{r.shareOfGdp == null ? <span className="text-slate-400">not on file</span> : pct(r.shareOfGdp, 1)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ConcentrationTable({ rows, flow, onSelect }: { rows: ConcentrationRow[]; flow: TradeFlow; onSelect: (iso3: string) => void }) {
  return (
    <div className="mt-2 max-h-[460px] overflow-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-xs" data-testid="concentration-table">
        <thead className="sticky top-0 bg-slate-50 text-slate-500">
          <tr><th className="px-3 py-2">Economy</th><th className="px-3 py-2">Largest {flow === "export" ? "buyer" : "supplier"}</th><th className="px-3 py-2 text-right">Its share</th><th className="px-3 py-2 text-right">Largest three</th><th className="px-3 py-2 text-right">Concentration index</th><th className="px-3 py-2 text-right">Partners</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.iso3} className="border-t border-slate-100">
              <td className="px-3 py-1.5"><button type="button" onClick={() => onSelect(r.iso3)} className="text-left font-medium text-slate-900 underline-offset-2 hover:underline">{r.name}</button> <span className="text-slate-400">{r.year}</span></td>
              <td className="px-3 py-1.5 text-slate-700">{r.topName}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.top?.share ?? null)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.topThree)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{r.hhi!.toFixed(2)}{r.hhi! >= HIGH_CONCENTRATION ? " ▲" : ""}</td>
              <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{r.partners}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LinksView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const country = /^[A-Z]{3}$/.test(params.get("country") ?? "") ? params.get("country") : null;
  const flow: TradeFlow = params.get("flow") === "import" ? "import" : "export";
  const set = (next: { country?: string | null; flow?: TradeFlow }) => {
    const q = new URLSearchParams(params.toString());
    if (next.country !== undefined) next.country ? q.set("country", next.country) : q.delete("country");
    if (next.flow) next.flow === "import" ? q.set("flow", "import") : q.delete("flow");
    router.replace(`${pathname}${q.size ? `?${q}` : ""}` as never, { scroll: false });
  };
  const select = (iso3: string) => set({ country: iso3 });

  const global = useJson<GlobalLinks>("/api/links");
  const detail = useJson<CountryLinks>(country ? `/api/links?country=${country}` : null);
  const g = global?.state === "done" ? global.data : null;
  const d = detail?.state === "done" ? detail.data : null;

  const side = d ? (flow === "export" ? d.exports : d.imports) : null;
  const arcs: Arc[] = d && d.country && side
    ? side.partners.map((p) => ({
        from: flow === "export" ? d.country!.iso3 : p.iso3, to: flow === "export" ? p.iso3 : d.country!.iso3, value: p.value,
        label: `${flow === "export" ? `${d.country!.name} to ${p.name}` : `${p.name} to ${d.country!.name}`}: ${usd(p.value)}`
      }))
    : (g?.flows ?? []).map((f) => ({ from: f.from, to: f.to, value: f.value, label: `${f.fromName} to ${f.toName}: ${usd(f.value)} (${f.year})` }));
  const hidden = arcs.filter((a) => !drawable(a.from) || !drawable(a.to)).length;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="links-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">Connections</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">How economies are tied together through goods trade: the largest flows, who relies on whom, and whose partners are few.</p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm print:hidden">
          <Link href="/overview" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Global dashboard</Link>
          <Link href="/world" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">World view</Link>
          <Link href="/risk" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Pressure points</Link>
          <Link href="/scenarios" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">What-if scenarios</Link>
        </nav>
      </header>

      {global?.state === "loading" && <div className="text-sm text-slate-500">Loading…</div>}
      {global?.state === "failed" && <EmptyState title="The trade links could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState>}
      {g?.status === "not_connected" && <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest trade</code> (see README).</EmptyState>}
      {g?.status === "no_data" && <EmptyState title="No trade data loaded yet">Run <code>m360 ingest trade</code> (see README).</EmptyState>}

      {g?.status === "ok" && (
        <>
          <section className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="section-title" data-testid="links-title">
                    {d?.country ? `${d.country.name}: ${flow === "export" ? "where its goods go" : "where its goods come from"}${d.year ? `, ${d.year}` : ""}` : `The ${g.flows.length} largest goods flows between two economies`}
                  </h2>
                  <InfoStateBadge state="observed" />
                </div>
                <p className="mt-1 max-w-3xl text-xs text-slate-600">
                  {d?.country
                    ? `The ${side?.partners.length ?? 0} largest partners are drawn. Select another economy on the map or in a table to move to it.`
                    : "Each line is one country's declared exports to another, in the latest year it has reported. Select an economy to see its own links."}
                  {hidden > 0 && ` ${hidden} of these flows involve an economy too small to draw at this scale; the table lists them.`}
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2 text-xs print:hidden">
                <label className="font-medium text-slate-600">Economy
                  <select data-testid="links-country" value={country ?? ""} onChange={(e) => set({ country: e.target.value || null })} className="mt-1 block w-60 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
                    <option value="">Whole world</option>
                    {g.countries.map((c) => <option key={c.iso3} value={c.iso3}>{c.name}{c.reports ? "" : " (does not report)"}</option>)}
                  </select>
                </label>
                {country && (
                  <div role="group" aria-label="Direction" className="flex overflow-hidden rounded-lg border border-slate-300">
                    {(["export", "import"] as const).map((f) => (
                      <button key={f} type="button" data-testid={`links-${f}`} aria-pressed={flow === f} onClick={() => set({ flow: f })} className={`px-3 py-1.5 font-medium ${flow === f ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}>
                        {f === "export" ? "Exports" : "Imports"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {detail?.state === "loading" && <div className="mt-3 text-sm text-slate-500">Loading…</div>}
            {detail?.state === "failed" && <div className="mt-3"><EmptyState title="This economy could not be loaded">The data service returned an error.</EmptyState></div>}
            {country && d && !d.country && <div className="mt-3"><EmptyState title="No trade data for this economy">It neither reports goods trade here nor appears as a partner.</EmptyState></div>}

            {(!country || d?.country) && (
              <div className="mt-3 grid gap-4 lg:grid-cols-5">
                <div className="lg:col-span-3"><FlowMap arcs={arcs} focus={d?.country?.iso3 ?? null} color={COLOR[flow]} onSelect={select} /></div>
                <div className="lg:col-span-2">
                  {d?.country && side ? (
                    side.partners.length ? (
                      <div data-testid="links-partners">
                        <Partners title={flow === "export" ? "Buyer" : "Supplier"} rows={side.partners} total={side.total} onSelect={select} />
                        <ConcentrationNote c={side.concentration} name={d.country.name} what={flow === "export" ? "buyer" : "supplier"} />
                      </div>
                    ) : <EmptyState title={`${d.country.name} does not report its goods trade here`}>The tables below use what other countries declare about their trade with it.</EmptyState>
                  ) : (
                    <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs" data-testid="links-flows">
                        <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">From</th><th className="px-3 py-2">To</th><th className="px-3 py-2 text-right">Value</th></tr></thead>
                        <tbody>
                          {g.flows.map((f) => (
                            <tr key={`${f.from}-${f.to}`} className="border-t border-slate-100">
                              <td className="px-3 py-1.5"><button type="button" onClick={() => select(f.from)} className="text-left font-medium text-slate-900 underline-offset-2 hover:underline">{f.fromName}</button></td>
                              <td className="px-3 py-1.5"><button type="button" onClick={() => select(f.to)} className="text-left text-slate-800 underline-offset-2 hover:underline">{f.toName}</button></td>
                              <td className="px-3 py-1.5 text-right tabular-nums">{usd(f.value)} <span className="text-slate-400">{f.year}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
            <Sources list={d?.country ? d.sources : g.sources} />
          </section>

          {d?.country && (
            <section className="card p-4" data-testid="links-dependence">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">Who relies on {d.country.name}</h2>
                <InfoStateBadge state="derived" />
              </div>
              <p className="mt-1 max-w-3xl text-xs text-slate-600">
                Shares are calculated here from each country&apos;s own declaration, so they are available even where {d.country.name} does not report. A large share shows exposure; it does not say how easily the trade could move elsewhere.
              </p>
              <div className="mt-3 grid gap-5 lg:grid-cols-2">
                <Dependents testid="links-sellers" title="As a market" lead={`Economies that send the largest share of their goods exports to ${d.country.name}.`} share="Share of its exports" rows={d.sellers} showGdp onSelect={select} />
                <Dependents testid="links-buyers" title="As a supplier" lead={`Economies that buy the largest share of their goods imports from ${d.country.name}.`} share="Share of its imports" rows={d.buyers} showGdp={false} onSelect={select} />
              </div>
              <div className="mt-3 text-xs">
                <Link href={{ pathname: "/scenarios" }} className="font-medium text-blue-700 underline underline-offset-2">Work out what a fall in {d.country.name}&apos;s imports would cost its suppliers</Link>
              </div>
            </section>
          )}

          {d?.country && d.banks && (
            <section className="card p-4" data-testid="links-banks">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">Bank lending across the border, end of {quarter(d.banks.period)}</h2>
                <InfoStateBadge state="observed" />
              </div>
              <p className="mt-1 max-w-3xl text-xs text-slate-600">
                What banks in one country are owed by residents of another: loans, deposits and securities. Only about thirty countries&apos; banks report by partner, and some pairs are withheld as confidential,
                so a lender missing from a list may still lend. Shares are calculated here.
              </p>
              <div className="mt-3 grid gap-5 lg:grid-cols-2">
                <div data-testid="banks-lenders">
                  <h3 className="text-sm font-semibold text-slate-800">Whose banks {d.country.name} owes</h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {d.banks.owedTotal != null ? `Banks in all reporting countries are owed ${usd(d.banks.owedTotal)}. Shares are of that total.` : "No total is published; shares are of the lenders listed."}
                  </p>
                  {d.banks.lenders.length ? <div className="mt-2"><Partners title="Lender" rows={d.banks.lenders} total={null} onSelect={select} /></div> : <p className="mt-2 text-xs text-slate-500">No lender is published for this economy.</p>}
                </div>
                <div data-testid="banks-borrowers">
                  <h3 className="text-sm font-semibold text-slate-800">Where {d.country.name}&apos;s banks have lent</h3>
                  {d.banks.borrowers.length ? (
                    <>
                      <p className="mt-0.5 text-xs text-slate-600">{usd(d.banks.lentTotal!)} to the economies its banks report on. Shares are of that sum.</p>
                      <div className="mt-2"><Partners title="Borrower" rows={d.banks.borrowers} total={null} onSelect={select} /></div>
                    </>
                  ) : <p className="mt-2 text-xs text-slate-500">{d.country.name}&apos;s banks do not report lending by partner to the BIS.</p>}
                </div>
              </div>
            </section>
          )}

          {!country && (
            <section className="card p-4" data-testid="links-concentration">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="section-title">Whose {flow === "export" ? "buyers" : "suppliers"} are few</h2>
                    <InfoStateBadge state="derived" />
                  </div>
                  <p className="mt-1 max-w-3xl text-xs text-slate-600">
                    Every reporting economy, most concentrated first. The index is the sum of squared partner shares, from 0 (spread evenly) to 1 (a single partner); ▲ marks 0.25 or more, the usual line for &quot;highly concentrated&quot;.
                  </p>
                </div>
                <div role="group" aria-label="Direction" className="flex overflow-hidden rounded-lg border border-slate-300 text-xs print:hidden">
                  {(["export", "import"] as const).map((f) => (
                    <button key={f} type="button" data-testid={`concentration-${f}`} aria-pressed={flow === f} onClick={() => set({ flow: f })} className={`px-3 py-1.5 font-medium ${flow === f ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}>
                      {f === "export" ? "Exports" : "Imports"}
                    </button>
                  ))}
                </div>
              </div>
              <ConcentrationTable rows={g.concentration[flow]} flow={flow} onSelect={select} />
            </section>
          )}
        </>
      )}
    </main>
  );
}
