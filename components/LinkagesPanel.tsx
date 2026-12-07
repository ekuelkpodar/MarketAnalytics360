"use client";

import { useEffect, useState } from "react";
import classNames from "classnames";
import { formatMillions, IndustryLinkages, LinkageBlock, LinkageParty } from "../lib/linkages";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; data: IndustryLinkages };

const MATCH_TEXT: Record<LinkageBlock["match"], (b: LinkageBlock) => { text: string; warn: boolean }> = {
  equivalent: (b) => ({ text: `BEA industry ${b.beaIndustries[0]?.code} (${b.beaIndustries[0]?.title}) covers the same businesses as this category.`, warn: false }),
  sum: (b) => ({ text: `The sum of ${b.beaIndustries.length} BEA industries that together make up this category: ${b.beaIndustries.map((i) => i.title).join("; ")}. Purchases between them are included.`, warn: false }),
  broader: (b) => ({ text: `BEA has no industry this narrow. Shown for ${b.beaIndustries[0]?.title} (${b.beaIndustries[0]?.code}), which contains this category and other businesses too.`, warn: true }),
  none: () => ({ text: "", warn: false })
};

export default function LinkagesPanel({ industryId }: { industryId: string }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    // The parent remounts this panel (key = industry id), so it always starts in "loading".
    let cancelled = false;
    fetch(`/api/industries/${encodeURIComponent(industryId)}/linkages`)
      .then(async (res) => {
        const data = (await res.json()) as IndustryLinkages;
        if (!cancelled) setLoad(res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, [industryId]);

  const data = load.state === "done" ? load.data : null;
  const block = data?.blocks.find((b) => b.naicsCode === active) ?? data?.blocks.find((b) => b.match !== "none") ?? data?.blocks[0];

  return (
    <div className="card p-4" data-testid="linkages-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm uppercase tracking-wide text-slate-500">Suppliers and customers</div>
          <div className="text-sm text-slate-700">What this industry buys and who buys from it, from the U.S. input-output accounts</div>
        </div>
        {data?.status === "ok" && block && block.match !== "none" && <InfoStateBadge state="derived" />}
      </div>
      <div className="mt-3">
        {load.state === "loading" && <div className="text-xs text-slate-500">Loading linkages...</div>}
        {load.state === "failed" && <EmptyState title="Linkages could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState>}
        {data?.status === "not_connected" && (
          <EmptyState title="Data backend not connected">Set <code>DATABASE_URL</code> on the server and run the ingestion pipeline (see README).</EmptyState>
        )}
        {data?.status === "unmapped" && <EmptyState title="No NAICS category for this profile">Input-output tables are organized by industry code, so there is nothing to show.</EmptyState>}
        {data?.status === "no_data" && <EmptyState title="Input-output table not loaded">Run <code>m360 ingest io</code> to load it.</EmptyState>}
        {data?.status === "ok" && block && (
          <>
            {data.blocks.length > 1 && (
              <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="NAICS categories">
                {data.blocks.map((b) => (
                  <button
                    key={b.naicsCode}
                    type="button"
                    role="tab"
                    aria-selected={b.naicsCode === block.naicsCode}
                    onClick={() => setActive(b.naicsCode)}
                    className={classNames("rounded-full border px-2.5 py-1 text-xs font-medium", b.naicsCode === block.naicsCode ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700")}
                  >
                    {b.naicsCode} {b.naicsTitle}
                  </button>
                ))}
              </div>
            )}
            <Block block={block} year={data.year!} />
            {data.dataset && (
              <div className="mt-3 text-[11px] text-slate-500" data-testid="linkages-source">
                Source: <a className="underline" href={data.dataset.sourceUrl} target="_blank" rel="noreferrer">{data.dataset.attribution}</a>, {data.dataset.name}.
                Benchmark year {data.year}; BEA publishes a new benchmark about every five years, so this describes the structure then, not today.
                Values are BEA&apos;s; the percentages are calculated here. Purchases include imported goods of the same kind.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Block({ block, year }: { block: LinkageBlock; year: number }) {
  if (block.match === "none") {
    return (
      <EmptyState title={`No BEA industry matches NAICS ${block.naicsCode}`}>
        BEA&apos;s industries only partly overlap this category, so their purchases and sales would describe a different set of businesses. Nothing is shown.
      </EmptyState>
    );
  }
  const m = MATCH_TEXT[block.match](block);
  const share = (part: number | null) => (part != null && block.output ? `${((part / block.output) * 100).toFixed(0)}% of output` : null);
  return (
    <div>
      <div className={classNames("rounded-lg border px-3 py-2 text-xs", m.warn ? "border-amber-200 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-700")} data-testid="linkages-match">
        {m.text}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3" data-testid="linkages-totals">
        {[
          { label: `Output, ${year}`, value: block.output, note: null },
          { label: "Bought from other producers", value: block.intermediate, note: share(block.intermediate) },
          { label: "Value added", value: block.valueAdded, note: [share(block.valueAdded), block.compensation != null && block.output ? `pay and benefits ${((block.compensation / block.output) * 100).toFixed(0)}%` : null].filter(Boolean).join(" · ") }
        ].map((t) => (
          <div key={t.label} className="rounded-lg border border-slate-200 p-3">
            <div className="text-xs text-slate-500">{t.label}</div>
            <div className="text-lg font-semibold text-slate-900">{t.value != null ? formatMillions(t.value) : "Not on file"}</div>
            {t.note && <div className="text-[11px] text-slate-500">{t.note}</div>}
          </div>
        ))}
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <PartyList testId="linkages-suppliers" title="Largest inputs" caption="Share of everything the industry buys from other producers" rows={block.suppliers} />
        <PartyList testId="linkages-customers" title="Largest buyers" caption="Share of all use of the industry's product" rows={block.customers} empty="BEA lists no product under this industry's code." />
      </div>
    </div>
  );
}

function PartyList({ title, caption, rows, testId, empty }: { title: string; caption: string; rows: LinkageParty[]; testId: string; empty?: string }) {
  const max = Math.max(...rows.map((r) => r.share ?? 0), 1);
  return (
    <div data-testid={testId}>
      <div className="text-sm font-semibold text-slate-800">{title}</div>
      <div className="text-[11px] text-slate-500">{caption}</div>
      {rows.length === 0 ? (
        <div className="mt-2 text-xs text-slate-500">{empty ?? "None on file."}</div>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {rows.map((r) => (
            <li key={r.code} className="text-xs" title={`${r.title}: ${formatMillions(r.value)}`}>
              <div className="flex justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1 text-slate-800">
                  <span className="truncate">{r.title}</span>
                  {r.kind === "final" && <span className="shrink-0 rounded-full border border-slate-200 px-1.5 text-[10px] text-slate-500">final use</span>}
                </span>
                <span className="shrink-0 tabular-nums text-slate-900">{r.share != null ? `${r.share.toFixed(1)}%` : "—"} <span className="text-slate-400">{formatMillions(r.value)}</span></span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-1.5 rounded-full" style={{ width: `${((r.share ?? 0) / max) * 100}%`, background: "#257de0" }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
