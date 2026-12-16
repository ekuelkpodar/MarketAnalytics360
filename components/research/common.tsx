"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DatasetInfo } from "../../lib/observedTypes";
import { regimeName } from "../../lib/research/regimes";

/** Colors for regime calls. Unknown or missing evidence is neutral gray, never a value color. */
export const REGIME_COLORS: Record<string, string> = {
  goldilocks: "#2a9d8f",
  reflation: "#e9a03b",
  stagflation: "#d1495b",
  disinflationary_slowdown: "#257de0",
  monetary_tightening: "#d1495b",
  monetary_easing: "#2a9d8f",
  credit_contraction: "#d1495b",
  credit_expansion: "#2a9d8f",
  volatility_expansion: "#d1495b",
  volatility_compression: "#2a9d8f",
  secular_expansion: "#2a9d8f",
  hawk_inflationary: "#e9a03b",
  hawk_deflationary: "#257de0",
  secular_transition: "#94a3b8",
  neutral: "#cbd5e1",
  unknown: "#e5e7eb"
};

export const regimeLabel = (id: string) => (id === "neutral" ? "No clear signal" : regimeName(id));

export function RegimeChip({ id, confidence }: { id: string; confidence?: string }) {
  const c = REGIME_COLORS[id] ?? "#94a3b8";
  const dark = !["neutral", "unknown", "secular_transition"].includes(id);
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ background: dark ? c : "#f1f5f9", color: dark ? "white" : "#334155", border: `1px solid ${dark ? c : "#cbd5e1"}` }}
      title={confidence ? `${regimeLabel(id)} (${confidence})` : regimeLabel(id)}
      data-regime={id}
    >
      {regimeLabel(id)}
      {confidence && confidence !== "clear" && <span className="font-normal opacity-80">· {confidence}</span>}
    </span>
  );
}

export function ResearchNav({ current }: { current: string }) {
  const links: [string, string][] = [
    ["/regimes", "Regimes"],
    ["/regimes/history", "Regime history"],
    ["/industries/regimes", "Industries × regimes"],
    ["/dragon", "Dragon portfolio lab"],
    ["/research", "Research library"],
    ["/overview", "Global dashboard"]
  ];
  return (
    <nav className="flex flex-wrap gap-2 text-sm print:hidden" aria-label="Research">
      {links.map(([href, label]) => (
        <Link
          key={href}
          href={href as never}
          aria-current={href === current ? "page" : undefined}
          className={`rounded-lg border px-3 py-1.5 font-medium ${href === current ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Sources({ datasets, testId }: { datasets: DatasetInfo[]; testId?: string }) {
  if (!datasets?.length) return null;
  return (
    <section className="card p-4 text-xs text-slate-600" data-testid={testId ?? "research-sources"}>
      <h2 className="section-title">Sources</h2>
      <ul className="mt-2 space-y-1">
        {datasets.map((d) => (
          <li key={d.id}>
            <a href={d.sourceUrl} className="font-medium text-slate-800 underline" target="_blank" rel="noreferrer">{d.name}</a> — {d.attribution}.{" "}
            {d.lastSuccess ? `Retrieved ${d.lastSuccess.slice(0, 10)}${d.isStale ? " (stale)" : ""}.` : "Never retrieved."}
            {d.redistribution === "restricted" && " Licence restricts redistribution: used in calculations only."}
          </li>
        ))}
      </ul>
    </section>
  );
}

export const AFFILIATION = "MarketAnalytics360 is not affiliated with Artemis Capital Management. The Dragon-inspired tools are independent implementations of published research ideas; they do not replicate any proprietary strategy, and simulated results are not guaranteed.";

/** Fetch JSON with a loading / failed / done state. A new url starts over in "loading". */
export function useJson<T>(url: string | null) {
  type Result = { state: "failed"; message?: string } | { state: "done"; data: T };
  const [result, setResult] = useState<{ url: string; value: Result } | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url)
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        setResult({ url, value: res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed", message: data?.error } });
      })
      .catch(() => !cancelled && setResult({ url, value: { state: "failed" } }));
    return () => {
      cancelled = true;
    };
  }, [url]);
  return result && result.url === url ? result.value : ({ state: "loading" } as const);
}

export const fmt = (x: number | null | undefined, d = 1, suffix = "") => (x === null || x === undefined || !Number.isFinite(x) ? "n/a" : `${x.toFixed(d)}${suffix}`);
export const signed = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "n/a" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`);
