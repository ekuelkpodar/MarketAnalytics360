"use client";

import Link from "next/link";
import { useState } from "react";
import type { IndustryResearch, IndustryRow } from "../../lib/server/research";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import { IndustryDetail } from "./IndustryRegimesView";
import { useJson } from "./common";

type Response = Pick<IndustryResearch, "status" | "model" | "taxonomyVersion" | "regimes" | "method" | "resilienceComponents"> & {
  row?: IndustryRow; rankedIndustries: number; overlapsWith: { id: string; name: string }[];
};

/** Regime tab on the industry profile: how this industry's market portfolio behaved across regimes. */
export default function IndustryRegimePanel({ industryId }: { industryId: string }) {
  const r = useJson<Response>(`/api/industries/${encodeURIComponent(industryId)}/regimes`);
  const [open, setOpen] = useState(false);
  const data = r.state === "done" && r.data.status === "ok" && r.data.row ? r.data : null;
  const row = data?.row;
  const best = row?.cells.filter((c) => c.classification === "positive" || c.classification === "strong_positive") ?? [];
  const worst = row?.cells.filter((c) => c.classification === "negative" || c.classification === "strong_negative") ?? [];
  const name = (id: string) => data?.regimes.find((g) => g.id === id)?.name ?? id;
  const res = row?.resilience?.scores ?? null;
  return (
    <div className="card p-4" data-testid="industry-regime-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><h2 className="section-title">Economic regimes</h2><InfoStateBadge state="derived" /></div>
        <Link href={"/industries/regimes" as never} className="text-xs font-medium text-slate-600 underline">All industries × regimes</Link>
      </div>
      {r.state === "loading" && <div className="mt-2 text-sm text-slate-500">Loading regime evidence…</div>}
      {r.state !== "loading" && !data && <div className="mt-2"><EmptyState title="No regime evidence on file">Run <code>m360 ingest history</code> to load long U.S. industry returns.</EmptyState></div>}
      {data && row && (
        <div className="mt-2 space-y-2 text-sm text-slate-700">
          <p>
            {row.fit === "unavailable" ? "No adequate stock-market series for this industry." : (
              <>Measured with {row.portfolios.join(" + ")} ({row.fit} fit){row.firstMonth ? ` since ${row.firstMonth}` : ""}. </>
            )}
            {best.length > 0 && <>Beat the market with statistical support in: <b>{best.map((c) => name(c.regime)).join(", ")}</b>. </>}
            {worst.length > 0 && <>Lagged it in: <b>{worst.map((c) => name(c.regime)).join(", ")}</b>. </>}
            {row.fit !== "unavailable" && best.length + worst.length === 0 && "No regime shows a difference from the market that survives the false-discovery test. "}
          </p>
          {res && (
            <div className="flex flex-wrap gap-2 text-xs">
              {data.resilienceComponents.filter((c) => c.measured).map((c) => (
                <span key={c.id} className="rounded border border-slate-200 px-2 py-0.5" title={c.basis}>{c.label}: <b className="tabular-nums">{res[c.id] === null ? "n/a" : Math.round(res[c.id] as number)}</b>/100</span>
              ))}
            </div>
          )}
          {data.overlapsWith.length > 0 && <p className="text-xs text-amber-700">Same portfolio as {data.overlapsWith.map((o) => o.name).join(", ")}.</p>}
          <button type="button" onClick={() => setOpen(!open)} className="text-xs font-medium underline" data-testid="industry-regime-toggle">{open ? "Hide" : "Show"} every regime, sensitivity and hypothesis</button>
          {open && <IndustryDetail row={row} data={{ regimes: data.regimes, resilienceComponents: data.resilienceComponents, rows: [] }} />}
          <p className="text-[11px] text-slate-500">Investment returns of U.S.-listed companies only; associations, not causes. Percentile scores rank against {data.rankedIndustries} mapped industries.</p>
        </div>
      )}
    </div>
  );
}
