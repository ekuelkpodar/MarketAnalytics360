"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CompareResult, formatIndicator, formatWorldPeriod, WorldPulse } from "../../lib/world";
import { EmptyState, InfoState, InfoStateBadge } from "../common/InfoState";
import { Sparkline } from "./charts";

interface Tile {
  label: string;
  value: string;
  note: string;
  state: InfoState;
  source: string;
  points: { period: string; value: number; revisions: number; forecast?: boolean }[];
}

const QUERIES: [string, string][] = [
  ["weo_gdp_growth", "WLD,USA,CHN"],
  ["weo_inflation", "WLD,USA"],
  ["policy_rate", "USA,EMU"]
];
const COMMODITIES = ["crude_oil_brent", "copper"];

function tilesFrom(results: CompareResult[], pulse: WorldPulse | null): Tile[] {
  const tiles: Tile[] = [];
  for (const r of results) {
    if (r.status !== "ok" || !r.indicator || !r.dataset) continue;
    for (const s of r.series) {
      // Outlook indicators show the first projected year; others the latest published value.
      const shown = (r.indicator.infoState === "forecast" && s.points.find((p) => p.forecast)) || s.points[s.points.length - 1];
      if (!shown) continue;
      tiles.push({
        label: `${s.country.name}: ${r.indicator.short.replace(" (IMF)", "")}`,
        value: formatIndicator(r.indicator.format, shown.value),
        note: `${formatWorldPeriod(shown.period, s.frequency)}${shown.forecast ? ", IMF projection" : ""}`,
        state: shown.forecast ? "forecast" : r.indicator.infoState === "forecast" ? "estimated" : r.indicator.infoState,
        source: r.dataset.attribution,
        points: s.points.slice(-24)
      });
    }
  }
  if (pulse?.status === "ok" && pulse.commodityDataset) {
    for (const key of COMMODITIES) {
      const c = pulse.commodities.find((x) => x.key === key);
      if (!c) continue;
      tiles.push({
        label: c.name.replace(/, world price$/, ""),
        value: `${formatIndicator("price", c.latest.value)} ${c.unit.replace("USD per ", "$/")}`,
        note: formatWorldPeriod(c.latest.period, "monthly"),
        state: "observed",
        source: pulse.commodityDataset.attribution,
        points: c.recent
      });
    }
  }
  return tiles;
}

/** Real macro figures from the data backend, shown wherever a page needs the wider economy at a glance. */
export default function MacroStrip() {
  const [state, setState] = useState<{ status: "loading" | "failed" | "not_connected" | "done"; tiles: Tile[] }>({ status: "loading", tiles: [] });

  useEffect(() => {
    let cancelled = false;
    const get = <T,>(url: string) => fetch(url).then((r) => r.json() as Promise<T>);
    Promise.all([Promise.all(QUERIES.map(([i, c]) => get<CompareResult>(`/api/world/compare?indicator=${i}&countries=${c}`))), get<WorldPulse>("/api/world/pulse")])
      .then(([results, pulse]) => {
        if (cancelled) return;
        if (pulse.status === "not_connected") setState({ status: "not_connected", tiles: [] });
        else setState({ status: "done", tiles: tilesFrom(results, pulse) });
      })
      .catch(() => !cancelled && setState({ status: "failed", tiles: [] }));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="macro-strip">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Global macro</div>
          <div className="text-lg font-semibold text-slate-900">Growth, prices, rates and commodities</div>
        </div>
        <Link href="/world" className="text-sm font-semibold text-emerald-700 underline underline-offset-2">Open the world view</Link>
      </div>
      <div className="mt-3">
        {state.status === "loading" && <div className="text-xs text-slate-500">Loading macro figures...</div>}
        {state.status === "failed" && <EmptyState title="Macro figures could not be loaded">Nothing is shown in their place.</EmptyState>}
        {state.status === "not_connected" && (
          <EmptyState title="Data backend not connected">
            Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest global</code> to show real macro figures here.
          </EmptyState>
        )}
        {state.status === "done" && state.tiles.length === 0 && <EmptyState title="No macro figures on file">Run <code>m360 ingest global</code>.</EmptyState>}
        {state.status === "done" && state.tiles.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {state.tiles.map((t) => (
              <div key={t.label} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs text-slate-600">{t.label}</div>
                  <InfoStateBadge state={t.state} />
                </div>
                <div className="mt-1 flex items-end justify-between gap-2">
                  <div>
                    <div className="text-xl font-semibold text-slate-900">{t.value}</div>
                    <div className="text-[11px] text-slate-500">{t.note} · {t.source}</div>
                  </div>
                  <Sparkline points={t.points} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
