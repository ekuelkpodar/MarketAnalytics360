"use client";

import { useEffect, useState } from "react";
import { IndustryInternational, InternationalTable } from "../lib/international";
import { plainUnit } from "../lib/world";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; data: IndustryInternational };
const TOP = 12;
const number = (v: number) => (Math.abs(v) >= 10000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 }).format(v) : v.toLocaleString("en-US", { maximumSignificantDigits: 4 }));

function Table({ table, country }: { table: InternationalTable; country: string }) {
  const picked = table.rows.find((r) => r.iso3 === country);
  const top = table.rows.slice(0, TOP);
  const rows = picked && !top.includes(picked) ? [...top, picked] : top;
  const what = table.measure === "employment" ? "Employment" : "Gross value added";
  return (
    <div className="rounded-lg border border-slate-200 p-3" data-testid={`international-${table.measure}-${table.level}`}>
      <div className="text-sm font-semibold text-slate-800">{what}: {table.scope.title}</div>
      <div className="text-[11px] text-slate-500">
        ISIC {table.level} {table.scope.code} · {plainUnit(0, table.unit).unit} · {table.rows.length} countries report it; the {Math.min(TOP, table.rows.length)} largest are listed
      </div>
      <table className="mt-2 w-full text-left text-xs">
        <thead className="text-slate-500"><tr><th className="py-1">Country</th><th className="py-1 text-right">Value</th><th className="py-1 text-right">Share of its total</th><th className="py-1 text-right">Year</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.iso3} className={r.iso3 === country ? "border-t border-slate-200 bg-sky-50 font-medium" : "border-t border-slate-100"}>
              <td className="py-1 pl-1 text-slate-900">{r.name}{r.flag ? <span className="text-slate-500"> ({r.flag.toLowerCase()})</span> : null}</td>
              <td className="py-1 text-right tabular-nums">{number(plainUnit(r.value, table.unit).value)}</td>
              <td className="py-1 text-right tabular-nums text-slate-700">{r.share != null ? `${r.share.toFixed(1)}%` : "not on file"}</td>
              <td className="py-1 pr-1 text-right text-slate-600">{r.year}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {country && !picked && <div className="mt-1 text-[11px] text-slate-500">The selected country does not report this figure through this source.</div>}
      {table.dataset && (
        <div className="mt-2 text-[11px] text-slate-500">
          Source: <a className="underline" href={table.dataset.sourceUrl} target="_blank" rel="noreferrer">{table.dataset.attribution}</a>, {table.dataset.name}.{" "}
          {table.dataset.lastSuccess ? `Last refreshed ${table.dataset.lastSuccess.slice(0, 10)}.` : ""} Shares are calculated here.
        </div>
      )}
    </div>
  );
}

/**
 * The industry outside the United States. International statistics use a coarser classification
 * (ISIC) than the profile, so each table names the international industry it is for.
 */
export default function InternationalPanel({ industryId }: { industryId: string }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [country, setCountry] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/industries/${encodeURIComponent(industryId)}/international`)
      .then(async (res) => {
        const data = (await res.json()) as IndustryInternational;
        if (!cancelled) setLoad(res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, [industryId]);

  const data = load.state === "done" ? load.data : null;
  const countries = data ? [...new Map(data.tables.flatMap((t) => t.rows).map((r) => [r.iso3, r.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])) : [];
  const hasDivision = data?.tables.some((t) => t.level === "division");

  return (
    <div className="card p-4" data-testid="international-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm uppercase tracking-wide text-slate-500">Other countries</div>
          <div className="text-sm text-slate-700">The same industry abroad, as far as international statistics can show it</div>
        </div>
        {data?.status === "ok" && <InfoStateBadge state="observed" />}
      </div>
      <div className="mt-3">
        {load.state === "loading" && <div className="text-xs text-slate-500">Loading international figures...</div>}
        {load.state === "failed" && <EmptyState title="International figures could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState>}
        {data?.status === "not_connected" && <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest industry-intl</code> (see README).</EmptyState>}
        {data?.status === "unmapped" && <EmptyState title="No international industry for this profile">The profile has no statistics category yet, so it cannot be matched to the international classification.</EmptyState>}
        {data?.status === "no_data" && (
          <EmptyState title="No international figures at a level that fits">
            {data.sections.length > 1
              ? `This profile spans ${data.sections.length} broad international sectors (${data.sections.map((s) => s.title).join("; ")}), so no single published figure describes it.`
              : "International industry data has not been loaded yet. Run the ingestion job (see README)."}
          </EmptyState>
        )}
        {data?.status === "ok" && (
          <>
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="international-scope">
              These figures are for a wider industry than the profile.{" "}
              {hasDivision
                ? `The closest international category is ISIC division ${data.divisions[0].code}, ${data.divisions[0].title}, published for European countries; worldwide, only the whole of ${data.sections[0]?.title.toLowerCase()} is published.`
                : `The profile falls in ${data.divisions.length} international divisions, so only the whole sector (${data.sections[0]?.title}) can be shown.`}
            </p>
            <label className="mt-3 block text-xs font-medium text-slate-600">
              Country to pick out
              <select data-testid="international-country" value={country} onChange={(e) => setCountry(e.target.value)} className="mt-1 block w-64 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900">
                <option value="">None</option>
                {countries.map(([iso3, name]) => <option key={iso3} value={iso3}>{name}</option>)}
              </select>
            </label>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {data.tables.map((t) => <Table key={`${t.measure}-${t.level}`} table={t} country={country} />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
