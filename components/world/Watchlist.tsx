"use client";

import { useEffect, useState } from "react";
import { CompareResult, CountryValue, formatIndicator, formatWorldPeriod, Indicator, indicatorById } from "../../lib/world";

const KEY = "m360_world_watch";
const MAX_ITEMS = 12;

export interface WatchItem {
  iso3: string;
  name: string;
  indicator: string;
  /** The value and period on screen when the item was added. */
  value: number;
  period: string;
  addedOn: string;
  /** Optional alert: flag the item when the latest value crosses this level. */
  alert?: { when: "above" | "below"; level: number };
}

export function readWatch(): WatchItem[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export const writeWatch = (list: WatchItem[]) => window.localStorage.setItem(KEY, JSON.stringify(list));

export function addWatch(list: WatchItem[], c: CountryValue, indicator: Indicator): WatchItem[] {
  const rest = list.filter((w) => !(w.iso3 === c.iso3 && w.indicator === indicator.id));
  return [...rest, { iso3: c.iso3, name: c.name, indicator: indicator.id, value: c.current.value, period: c.current.period, addedOn: new Date().toISOString().slice(0, 10) }].slice(-MAX_ITEMS);
}

type Latest = { value: number; period: string; frequency: string } | "none" | "loading";

/** True when the latest value is past the alert level. */
export function alertFires(item: WatchItem, latest: number): boolean {
  return item.alert ? (item.alert.when === "above" ? latest > item.alert.level : latest < item.alert.level) : false;
}

/**
 * Country and indicator pairs the reader chose to follow. Each shows what has changed since it
 * was added and whether an alert level has been crossed. The list lives in this browser only;
 * it is checked when the page is opened, and nothing is sent anywhere.
 */
export default function Watchlist({
  items, asOf, onChange, onOpen
}: {
  items: WatchItem[]; asOf: string | null; onChange: (list: WatchItem[]) => void; onOpen: (iso3: string, indicator: string) => void;
}) {
  const [latest, setLatest] = useState<Record<string, Latest>>({});
  const keys = items.map((w) => `${w.iso3}|${w.indicator}`).join(",");
  useEffect(() => {
    let cancelled = false;
    const byIndicator = new Map<string, string[]>();
    for (const key of keys ? keys.split(",") : []) {
      const [iso3, indicator] = key.split("|");
      byIndicator.set(indicator, [...(byIndicator.get(indicator) ?? []), iso3]);
    }
    for (const [indicator, countries] of byIndicator) {
      fetch(`/api/world/compare?indicator=${indicator}&countries=${countries.join(",")}${asOf ? `&asOf=${asOf}` : ""}`)
        .then((res) => res.json() as Promise<CompareResult>)
        .then((data) => {
          if (cancelled) return;
          const found: Record<string, Latest> = {};
          for (const iso3 of countries) {
            const s = data.series?.find((x) => x.country.iso3 === iso3);
            const actual = s?.points.filter((p) => !p.forecast) ?? [];
            const last = actual[actual.length - 1];
            found[`${iso3}|${indicator}`] = s && last ? { value: last.value, period: last.period, frequency: s.frequency } : "none";
          }
          setLatest((prev) => ({ ...prev, ...found }));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [keys, asOf]);

  if (items.length === 0) return null;
  const update = (item: WatchItem, patch: Partial<WatchItem>) => onChange(items.map((w) => (w === item ? { ...w, ...patch } : w)));
  return (
    <section className="card p-4 print:hidden" data-testid="watchlist">
      <h2 className="section-title">Watchlist</h2>
      <p className="mt-1 text-xs text-slate-600">
        Kept in this browser only and checked each time this page opens. Nothing is emailed or pushed; an alert shows here when its level is crossed.
      </p>
      <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr><th className="px-3 py-2">Watching</th><th className="px-3 py-2">When added</th><th className="px-3 py-2">Latest</th><th className="px-3 py-2">Alert me when</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody>
            {items.map((w) => {
              const ind = indicatorById(w.indicator);
              if (!ind) return null;
              const now = latest[`${w.iso3}|${w.indicator}`] ?? "loading";
              const fmt = (v: number) => formatIndicator(ind.format, v);
              const changed = typeof now === "object" && (now.value !== w.value || now.period !== w.period);
              const fires = typeof now === "object" && alertFires(w, now.value);
              return (
                <tr key={`${w.iso3}|${w.indicator}`} className="border-t border-slate-100" data-watch-alert={fires || undefined}>
                  <td className="px-3 py-1.5">
                    <button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => onOpen(w.iso3, w.indicator)}>{w.name}: {ind.short}</button>
                  </td>
                  <td className="px-3 py-1.5 text-slate-600">{fmt(w.value)} on {w.addedOn}</td>
                  <td className="px-3 py-1.5">
                    {now === "loading" ? <span className="text-slate-400">Checking…</span> : now === "none" ? <span className="text-slate-500">No value on file</span> : (
                      <>
                        <span className="tabular-nums text-slate-900">{fmt(now.value)}</span> <span className="text-slate-500">{formatWorldPeriod(now.period, now.frequency)}</span>{" "}
                        {changed ? <span className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-800">Changed</span> : <span className="text-slate-400">No change</span>}
                        {fires && <span className="ml-1 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">Alert: {w.alert!.when} {fmt(w.alert!.level)}</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-1">
                      <select aria-label={`Alert direction for ${w.name} ${ind.short}`} value={w.alert?.when ?? ""} onChange={(e) => update(w, { alert: e.target.value ? { when: e.target.value as "above" | "below", level: w.alert?.level ?? w.value } : undefined })} className="rounded border border-slate-300 bg-white px-1 py-0.5">
                        <option value="">No alert</option><option value="above">Above</option><option value="below">Below</option>
                      </select>
                      {w.alert && (
                        <input type="number" step="any" aria-label={`Alert level for ${w.name} ${ind.short}`} value={w.alert.level} onChange={(e) => update(w, { alert: { when: w.alert!.when, level: Number(e.target.value) } })} className="w-24 rounded border border-slate-300 px-1 py-0.5 tabular-nums" />
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <button type="button" aria-label={`Stop watching ${w.name} ${ind.short}`} className="text-slate-400 hover:text-rose-600" onClick={() => onChange(items.filter((x) => x !== w))}>Remove</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
