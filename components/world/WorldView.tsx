"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import classNames from "classnames";
import { DatasetInfo } from "../../lib/observedTypes";
import {
  binFor, buildScale, CompareResult, CountryDetail, CountryGroup, CountryValue, CYCLE_LABELS, CYCLE_METHOD, formatIndicator, formatWorldPeriod, Indicator,
  INDICATOR_CATEGORIES, indicatorById, INDICATORS, indexSeries, MAX_COMPARE, median, percentChange, SERIES_COLORS, shareOf, standardGroups, WorldOverview, WorldPulse
} from "../../lib/world";
import { EmptyState, InfoStateBadge } from "../common/InfoState";
import AskBox from "./AskBox";
import { indicatorFormatter, SeriesChart, Sparkline } from "./charts";
import { ConditionsPanel, IndustriesPanel, ScorecardPanel, TradePanel } from "./CountryExtras";
import { AnaloguesPanel, NowcastPanel, PressurePanel, ProjectionsPanel, RegimePanel } from "./CountryInsights";
import ScatterSection from "./ScatterSection";
import Watchlist, { addWatch, readWatch, WatchItem, writeWatch } from "./Watchlist";
import WorldMap from "./WorldMap";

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

const SHARE_INDICATORS = new Set(["gdp_usd", "population"]);
const SAVED_KEY = "m360_world_views";
const GROUPS_KEY = "m360_world_groups";
type SavedView = { name: string; indicator: string; country: string | null; compare: string[]; asOf: string | null; y?: string; group?: string | null };
type ViewState = Required<Omit<SavedView, "name">>;

const DEFAULT_VIEW: ViewState = { indicator: "gdp_growth", country: null, compare: ["USA", "CHN", "DEU"], asOf: null, y: "gdp_per_capita_ppp", group: null };

function readUrl(): ViewState {
  const q = new URLSearchParams(window.location.search);
  const indicator = q.get("indicator");
  const asOf = q.get("asOf");
  return {
    indicator: indicator && indicatorById(indicator) ? indicator : DEFAULT_VIEW.indicator,
    country: /^[A-Z]{3}$/.test(q.get("country") ?? "") ? q.get("country") : null,
    compare: q.get("compare") ? q.get("compare")!.split(",").filter((c) => /^[A-Z]{3}$/.test(c)).slice(0, MAX_COMPARE) : DEFAULT_VIEW.compare,
    asOf: asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : null,
    y: indicatorById(q.get("y") ?? "") ? q.get("y")! : DEFAULT_VIEW.y,
    group: q.get("group") || null
  };
}

function toQuery(view: ViewState): string {
  const q = new URLSearchParams({ indicator: view.indicator });
  if (view.country) q.set("country", view.country);
  if (view.compare.length) q.set("compare", view.compare.join(","));
  if (view.asOf) q.set("asOf", view.asOf);
  if (view.y !== DEFAULT_VIEW.y) q.set("y", view.y);
  if (view.group) q.set("group", view.group);
  return q.toString();
}

export default function WorldView() {
  const [view, setView] = useState<ViewState | null>(null);
  const [saved, setSaved] = useState<SavedView[]>([]);
  const [customGroups, setCustomGroups] = useState<CountryGroup[]>([]);
  const [watch, setWatch] = useState<WatchItem[]>([]);

  useEffect(() => {
    // The view lives in the address bar so it can be shared; read it once the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(readUrl());
    try {
      setSaved(JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? "[]"));
      setCustomGroups(JSON.parse(window.localStorage.getItem(GROUPS_KEY) ?? "[]"));
      setWatch(readWatch());
    } catch {
      /* a damaged list is ignored */
    }
  }, []);
  useEffect(() => {
    if (view) window.history.replaceState(null, "", `${window.location.pathname}?${toQuery(view)}`);
  }, [view]);

  const asOfParam = view?.asOf ? `&asOf=${view.asOf}` : "";
  const overview = useJson<WorldOverview>(view ? `/api/world?indicator=${view.indicator}${asOfParam}` : null);
  const country = useJson<CountryDetail>(view?.country ? `/api/world/countries/${view.country}?${asOfParam.slice(1)}` : null);
  const compare = useJson<CompareResult>(view && view.compare.length ? `/api/world/compare?indicator=${view.indicator}&countries=${view.compare.join(",")}${asOfParam}` : null);
  const second = useJson<WorldOverview>(view ? `/api/world?indicator=${view.y}${asOfParam}` : null);
  const pulse = useJson<WorldPulse>("/api/world/pulse");

  if (!view) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  const indicator = indicatorById(view.indicator)!;
  const update = (patch: Partial<ViewState>) => setView((v) => (v ? { ...v, ...patch } : v));
  const toggleCompare = (iso3: string) =>
    update({ compare: view.compare.includes(iso3) ? view.compare.filter((c) => c !== iso3) : [...view.compare, iso3].slice(-MAX_COMPARE) });
  const persist = (list: SavedView[]) => {
    setSaved(list);
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(list));
  };
  const notConnected = overview.state === "done" && overview.data.status === "not_connected";
  const names = overview.state === "done" ? [...overview.data.countries, ...overview.data.aggregates] : [];
  const economies = overview.state === "done" ? overview.data.countries : [];
  const groups = [...customGroups, ...standardGroups(economies)];
  const group = groups.find((g) => g.id === view.group) ?? null;
  const saveGroups = (list: CountryGroup[]) => {
    setCustomGroups(list);
    window.localStorage.setItem(GROUPS_KEY, JSON.stringify(list));
  };
  const saveWatch = (list: WatchItem[]) => {
    setWatch(list);
    writeWatch(list);
  };

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6" data-testid="world-view">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">MarketAnalytics360</div>
          <h1 className="text-2xl font-semibold text-slate-900">World view</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Country-level indicators from the World Bank, the IMF, the Bank for International Settlements, the OECD, Eurostat and the ILO. Every
            figure is the publisher&apos;s unless it is labeled as calculated here; where a country has no value, none is shown.
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-sm print:hidden">
          <Link href="/overview" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Global dashboard</Link>
          <Link href="/links" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Connections</Link>
          <Link href="/risk" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Pressure points</Link>
          <Link href="/scenarios" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">What-if scenarios</Link>
          <Link href="/regimes" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Economic regimes</Link>
          <Link href="/dragon" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Portfolio lab</Link>
          <Link href="/data" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Data and coverage</Link>
          <button type="button" data-testid="print-button" onClick={() => window.print()} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Print or save as PDF</button>
          <Link href="/" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Industry console</Link>
          <Link href="/os" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">OS prototype</Link>
        </nav>
      </header>

      <section className="card flex flex-wrap items-end gap-4 p-4" aria-label="View controls">
        <label className="text-xs font-medium text-slate-600">
          Indicator
          <select
            data-testid="indicator-select"
            className="mt-1 block w-72 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900"
            value={view.indicator}
            onChange={(e) => update({ indicator: e.target.value })}
          >
            {INDICATOR_CATEGORIES.map((category) => (
              <optgroup key={category} label={category}>
                {INDICATORS.filter((i) => i.category === category).map((i) => (
                  <option key={i.id} value={i.id}>{i.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          As known on
          <input
            type="date"
            data-testid="as-of"
            className="mt-1 block rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900"
            value={view.asOf ?? ""}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => update({ asOf: e.target.value || null })}
          />
        </label>
        {view.asOf && (
          <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50" onClick={() => update({ asOf: null })}>
            Back to latest
          </button>
        )}
        <GroupControl groups={groups} custom={customGroups} value={view.group} economies={economies} onPick={(id) => update({ group: id })} onChange={saveGroups} />
        <SavedViews saved={saved} current={view} onLoad={(v) => setView(v)} onChange={persist} />
        <p className="basis-full text-xs text-slate-500">
          {view.asOf
            ? `Showing values as this app had them on ${view.asOf}: revisions first seen after that date are left out. History starts when a dataset was first loaded here, so dates before that show nothing.`
            : "Showing the latest published values. Pick a date to see what was known then."}
        </p>
      </section>

      {notConnected ? (
        <EmptyState title="Data backend not connected">
          Set <code>DATABASE_URL</code> on the server and run <code>m360 ingest global</code> (see README) to load country data.
        </EmptyState>
      ) : (
        <>
          <Watchlist items={watch} asOf={view.asOf} onChange={saveWatch} onOpen={(iso3, id) => update({ country: iso3, indicator: id })} />
          <OverviewSection load={overview} indicator={indicator} selected={view.country} compare={view.compare} asOf={view.asOf} group={group} onSelect={(iso3) => update({ country: iso3 })} />
          {view.country && (
            <CountrySection
              load={country} compare={view.compare} onCompare={toggleCompare} onClose={() => update({ country: null })}
              onIndicator={(id) => update({ indicator: id })} onSelect={(iso3) => update({ country: iso3 })}
              watching={watch.some((w) => w.iso3 === view.country && w.indicator === indicator.id)}
              onWatch={() => {
                const c = economies.find((e) => e.iso3 === view.country);
                if (c) saveWatch(addWatch(watch, c, indicator));
              }}
              watchLabel={indicator.short}
            />
          )}
          <ScatterSection x={indicator} y={indicatorById(view.y)!} xLoad={overview} yLoad={second} group={group} compare={view.compare} selected={view.country} onY={(id) => update({ y: id })} onSelect={(iso3) => update({ country: iso3 })} />
          <CompareSection load={compare} indicator={indicator} selected={view.compare} options={names} onToggle={toggleCompare} />
          <PulseSection load={pulse} onSelect={(iso3) => update({ country: iso3 })} />
          <AskBox countries={[...new Set([...(view.country ? [view.country] : []), ...view.compare])].slice(0, MAX_COMPARE)} names={names} />
        </>
      )}
    </main>
  );
}

function SavedViews({ saved, current, onLoad, onChange }: { saved: SavedView[]; current: ViewState; onLoad: (v: ViewState) => void; onChange: (list: SavedView[]) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="ml-auto text-xs text-slate-600 print:hidden" data-testid="saved-views">
      <div className="font-medium">Saved views <span className="font-normal text-slate-400">(kept in this browser only)</span></div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {saved.map((s) => (
          <span key={s.name} className="inline-flex items-center rounded-full border border-slate-300 bg-white">
            <button type="button" className="px-2 py-1 text-slate-800 hover:underline" onClick={() => onLoad({ indicator: s.indicator, country: s.country, compare: s.compare, asOf: s.asOf, y: s.y ?? DEFAULT_VIEW.y, group: s.group ?? null })}>{s.name}</button>
            <button type="button" aria-label={`Delete saved view ${s.name}`} className="border-l border-slate-200 px-1.5 py-1 text-slate-400 hover:text-rose-600" onClick={() => onChange(saved.filter((x) => x.name !== s.name))}>×</button>
          </span>
        ))}
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n) return;
            onChange([...saved.filter((x) => x.name !== n), { name: n, ...current }]);
            setName("");
          }}
        >
          <input aria-label="Name for this view" placeholder="Name this view" value={name} onChange={(e) => setName(e.target.value)} className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-xs" />
          <button type="submit" className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-50">Save</button>
        </form>
      </div>
    </div>
  );
}

/** Limit the page to a set of countries: a World Bank group, or one made here and kept in this browser. */
function GroupControl({
  groups, custom, value, economies, onPick, onChange
}: {
  groups: CountryGroup[]; custom: CountryGroup[]; value: string | null; economies: CountryValue[]; onPick: (id: string | null) => void; onChange: (list: CountryGroup[]) => void;
}) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const kinds: [string, CountryGroup[]][] = [
    ["My groups", custom],
    ["World Bank regions", groups.filter((g) => g.id.startsWith("region:"))],
    ["World Bank income groups", groups.filter((g) => g.id.startsWith("income:"))]
  ];
  return (
    <div className="text-xs font-medium text-slate-600 print:hidden" data-testid="group-control">
      <label>
        Countries shown
        <select data-testid="group-select" className="mt-1 block w-56 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900" value={value ?? ""} onChange={(e) => onPick(e.target.value || null)}>
          <option value="">All economies</option>
          {kinds.map(([label, list]) => list.length > 0 && (
            <optgroup key={label} label={label}>
              {list.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.members.length})</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <details className="mt-1 font-normal">
        <summary className="cursor-pointer text-slate-500">Make a group</summary>
        <form
          className="mt-1 w-56 space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n || members.length === 0) return;
            const id = `custom:${n}`;
            onChange([...custom.filter((g) => g.id !== id), { id, name: n, members }]);
            onPick(id);
            setName("");
            setMembers([]);
          }}
        >
          <input aria-label="Group name" placeholder="Group name" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1" />
          <select multiple size={6} aria-label="Group members" data-testid="group-members" value={members} onChange={(e) => setMembers([...e.target.selectedOptions].map((o) => o.value))} className="w-full rounded-lg border border-slate-300 px-1 py-1">
            {economies.map((c) => <option key={c.iso3} value={c.iso3}>{c.name}</option>)}
          </select>
          <div className="flex items-center gap-2">
            <button type="submit" className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-50">Save group</button>
            {value?.startsWith("custom:") && (
              <button type="button" className="text-rose-700 underline-offset-2 hover:underline" onClick={() => { onChange(custom.filter((g) => g.id !== value)); onPick(null); }}>Delete this group</button>
            )}
          </div>
          <div className="text-[11px] text-slate-400">Hold Ctrl or Cmd to pick several. Kept in this browser only.</div>
        </form>
      </details>
    </div>
  );
}

function SourceLine({ dataset, extra }: { dataset: DatasetInfo | null; extra?: string }) {
  if (!dataset) return null;
  return (
    <div className="mt-2 text-[11px] text-slate-500" data-testid="world-source">
      Source: <a className="underline" href={dataset.sourceUrl} target="_blank" rel="noreferrer">{dataset.attribution}</a>, {dataset.name}.{" "}
      {dataset.lastSuccess ? `Last refreshed ${dataset.lastSuccess.slice(0, 10)}.` : "Never loaded."}{" "}
      {dataset.isStale && <span className="font-semibold text-amber-700">Overdue for a refresh ({dataset.refreshCadence.toLowerCase()}). </span>}
      {dataset.redistribution === "review" && "Terms of use to be reviewed before redistribution. "}
      {extra}
    </div>
  );
}

function OverviewSection({
  load, indicator, selected, compare, asOf, group, onSelect
}: {
  load: Load<WorldOverview>; indicator: Indicator; selected: string | null; compare: string[]; asOf: string | null; group: CountryGroup | null; onSelect: (iso3: string) => void;
}) {
  const [mode, setMode] = useState<"value" | "share">("value");
  const [hover, setHover] = useState<string | null>(null);
  const [display, setDisplay] = useState<"map" | "tiles" | "table">("map");
  const showTable = display === "table";
  const canShare = SHARE_INDICATORS.has(indicator.id);
  const share = canShare && mode === "share";
  const data = load.state === "done" ? load.data : null;
  const world = data?.aggregates.find((a) => a.iso3 === "WLD") ?? null;

  const cells = useMemo(() => {
    if (!data) return [];
    return data.countries.filter((c) => !group || group.members.includes(c.iso3)).flatMap((c) => {
      const total = world && world.current.period === c.current.period ? world.current.value : null;
      const shown = share ? shareOf(c.current.value, total) : c.current.value;
      return shown == null ? [] : [{ c, shown }];
    });
  }, [data, share, world, group]);
  const scale = useMemo(() => buildScale(cells.map((x) => x.shown)), [cells]);
  const fmt = (v: number) => (share ? `${v.toFixed(2)}%` : formatIndicator(indicator.format, v));
  const regions = useMemo(() => {
    const groups = new Map<string, typeof cells>();
    for (const cell of cells) {
      const key = cell.c.region ?? "Other";
      groups.set(key, [...(groups.get(key) ?? []), cell]);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [cells]);
  const ranked = useMemo(() => [...cells].sort((a, b) => b.shown - a.shown), [cells]);
  const active = cells.find((x) => x.c.iso3 === (hover ?? selected));
  const periods = [...new Set(cells.map((x) => x.c.current.period))].sort();
  const state = share ? "derived" : indicator.infoState;

  return (
    <section className="card p-4" data-testid="world-overview">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="section-title">{indicator.label}</h2>
            <InfoStateBadge state={state} />
          </div>
          <p className="mt-1 max-w-3xl text-xs text-slate-600">
            {indicator.description} {share && "Shown as each country's share of the World Bank's world total for the same year, calculated here."}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {canShare && (
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label="How to show values">
              {(["value", "share"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={classNames("px-2.5 py-1.5 font-medium", mode === m ? "bg-slate-900 text-white" : "bg-white text-slate-700")}>
                  {m === "value" ? "Level" : "Share of world"}
                </button>
              ))}
            </div>
          )}
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 print:hidden" role="group" aria-label="How to lay out the countries">
            {(["map", "tiles", "table"] as const).map((d) => (
              <button key={d} type="button" data-testid={`display-${d}`} aria-pressed={display === d} onClick={() => setDisplay(d)} className={classNames("px-2.5 py-1.5 font-medium capitalize", display === d ? "bg-slate-900 text-white" : "bg-white text-slate-700")}>
                {d}
              </button>
            ))}
          </div>
          <a data-testid="export-csv" href={`/api/world?indicator=${indicator.id}&format=csv${asOf ? `&asOf=${asOf}` : ""}`} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
            Download CSV
          </a>
        </div>
      </div>

      {load.state === "loading" && <div className="mt-4 text-xs text-slate-500">Loading country values…</div>}
      {load.state === "failed" && <div className="mt-4"><EmptyState title="Country values could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState></div>}
      {data && cells.length === 0 && (
        <div className="mt-4">
          <EmptyState title="No values on file">
            {asOf ? `Nothing for this indicator had been loaded by ${asOf}.` : "This dataset has not been loaded yet. Run the ingestion job (see README)."}
          </EmptyState>
        </div>
      )}
      {data && cells.length > 0 && (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="world-aggregates">
            {["WLD", "HIC", "LMY", "EMU"].flatMap((code) => {
              const a = data.aggregates.find((x) => x.iso3 === code);
              if (!a) return [];
              const change = a.previous ? a.current.value - a.previous.value : null;
              return [
                <div key={code} className="rounded-lg border border-slate-200 p-3">
                  <div className="text-xs text-slate-500">{a.name}</div>
                  <div className="mt-0.5 text-xl font-semibold text-slate-900">{formatIndicator(indicator.format, a.current.value)}</div>
                  <div className="text-[11px] text-slate-500">
                    {formatWorldPeriod(a.current.period, a.frequency)}{a.current.forecast ? " · projection" : ""}
                    {change != null && a.previous && (indicator.format === "percent" || indicator.format === "rate"
                      ? ` · ${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(1)} points on ${formatWorldPeriod(a.previous.period, a.frequency)}`
                      : ` · ${(percentChange(a.previous.value, a.current.value) ?? 0).toFixed(1)}% on ${formatWorldPeriod(a.previous.period, a.frequency)}`)}
                  </div>
                </div>
              ];
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600" data-testid="world-legend">
            <span className="font-medium">{scale.diverging ? "Below zero in red, above in blue:" : "Light is low, dark is high:"}</span>
            {scale.bins.map((b) => (
              <span key={b.color} className="inline-flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: b.color }} />
                {fmt(b.from)} to {fmt(b.to)}
              </span>
            ))}
            <span className="text-slate-400">Each color holds a similar number of countries.</span>
          </div>
          <div className="mt-1 min-h-[20px] text-xs text-slate-700" data-testid="world-readout" aria-live="polite">
            {active ? (
              <>
                <span className="font-semibold">{active.c.name}</span>: {fmt(active.shown)} in {formatWorldPeriod(active.c.current.period, active.c.frequency)}
                {active.c.current.forecast && " (projection)"}
                {!share && active.c.previous && `, ${formatIndicator(indicator.format, active.c.previous.value)} in ${formatWorldPeriod(active.c.previous.period, active.c.frequency)}`}
                {active.c.current.revisions > 0 && `, revised ${active.c.current.revisions} time${active.c.current.revisions > 1 ? "s" : ""}`}
              </>
            ) : (
              <span className="text-slate-400">Point at a country for its value; select it for the full picture.</span>
            )}
          </div>

          {group && (
            <div className="mt-1 text-xs text-slate-700" data-testid="group-summary">
              <span className="font-semibold">{group.name}</span>: {cells.length} of {group.members.length} members have a value; the middle value is{" "}
              {fmt(median(cells.map((x) => x.shown))!)}. <span className="text-slate-500">Calculated here.</span>
            </div>
          )}
          {display === "map" ? (
            <div className="mt-2">
              <WorldMap
                values={new Map(cells.map(({ c, shown }) => [c.iso3, { shown, label: `${fmt(shown)} (${formatWorldPeriod(c.current.period, c.frequency)})` }]))}
                bins={scale.bins} selected={selected} highlighted={compare} onHover={setHover} onSelect={onSelect}
              />
            </div>
          ) : !showTable ? (
            <div className="mt-2 space-y-3" data-testid="world-tiles">
              {regions.map(([region, list]) => (
                <div key={region}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{region}</div>
                  <div className="mt-1 flex flex-wrap gap-[2px]">
                    {list.map(({ c, shown }) => {
                      const bin = binFor(scale.bins, shown);
                      return (
                        <button
                          key={c.iso3}
                          type="button"
                          data-iso3={c.iso3}
                          title={`${c.name}: ${fmt(shown)} (${formatWorldPeriod(c.current.period, c.frequency)})`}
                          onMouseEnter={() => setHover(c.iso3)}
                          onMouseLeave={() => setHover(null)}
                          onFocus={() => setHover(c.iso3)}
                          onBlur={() => setHover(null)}
                          onClick={() => onSelect(c.iso3)}
                          aria-pressed={selected === c.iso3}
                          className={classNames(
                            "h-11 w-[58px] rounded-[4px] px-1 text-left leading-tight outline-offset-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900",
                            bin?.dark ? "text-white" : "text-slate-900",
                            selected === c.iso3 && "ring-2 ring-slate-900 ring-offset-1",
                            compare.includes(c.iso3) && selected !== c.iso3 && "ring-1 ring-slate-500"
                          )}
                          style={{ background: bin?.color }}
                        >
                          <div className="text-[10px] font-semibold">{c.iso3}</div>
                          <div className="truncate text-[10px]">{fmt(shown)}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-2 max-h-[420px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs" data-testid="world-table">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr><th className="px-3 py-2">Rank</th><th className="px-3 py-2">Country</th><th className="px-3 py-2">Region</th><th className="px-3 py-2 text-right">{share ? "Share of world" : indicator.unit}</th><th className="px-3 py-2">Period</th><th className="px-3 py-2">Recent</th></tr>
                </thead>
                <tbody>
                  {ranked.map(({ c, shown }, i) => (
                    <tr key={c.iso3} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-1.5 text-slate-500">{i + 1}</td>
                      <td className="px-3 py-1.5"><button type="button" className="font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => onSelect(c.iso3)}>{c.name}</button></td>
                      <td className="px-3 py-1.5 text-slate-600">{c.region}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{fmt(shown)}</td>
                      <td className="px-3 py-1.5 text-slate-600">{formatWorldPeriod(c.current.period, c.frequency)}{c.current.forecast ? " · projection" : ""}</td>
                      <td className="px-3 py-1"><Sparkline points={c.recent} width={80} height={20} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <RankList title="Highest" rows={ranked.slice(0, 5)} fmt={fmt} onSelect={onSelect} />
            <RankList title="Lowest" rows={ranked.slice(-5).reverse()} fmt={fmt} onSelect={onSelect} />
          </div>
          <SourceLine
            dataset={data.dataset}
            extra={`${cells.length} economies have a value${periods.length > 1 ? `, for periods from ${formatWorldPeriod(periods[0], cells[0].c.frequency)} to ${formatWorldPeriod(periods[periods.length - 1], cells[0].c.frequency)}; each economy is shown for its own period` : ""}. Economies with none are not colored.`}
          />
          {data.outdated.length > 0 && (
            <details className="mt-1 text-[11px] text-slate-500" data-testid="world-outdated">
              <summary className="cursor-pointer">{data.outdated.length} economies are left out because their newest value is too old to compare</summary>
              <p className="mt-1">{data.outdated.map((o) => `${o.name} (${formatWorldPeriod(o.period, cells[0].c.frequency)})`).join(", ")}.</p>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function RankList({ title, rows, fmt, onSelect }: { title: string; rows: { c: CountryValue; shown: number }[]; fmt: (v: number) => string; onSelect: (iso3: string) => void }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="text-xs font-semibold text-slate-700">{title}</div>
      <ol className="mt-1 space-y-0.5 text-xs">
        {rows.map(({ c, shown }) => (
          <li key={c.iso3} className="flex justify-between gap-2">
            <button type="button" className="truncate text-left text-slate-800 underline-offset-2 hover:underline" onClick={() => onSelect(c.iso3)}>{c.name}</button>
            <span className="tabular-nums text-slate-900">{fmt(shown)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const SECTOR_TEXT = {
  agriculture: { label: "Agriculture, forestry and fishing", indicator: "agriculture_va_gdp" },
  industry: { label: "Industry, including construction", indicator: "industry_va_gdp" },
  services: { label: "Services", indicator: "services_va_gdp" }
} as const;

function CountrySection({
  load, compare, onCompare, onClose, onIndicator, onSelect, watching, onWatch, watchLabel
}: {
  load: Load<CountryDetail>; compare: string[]; onCompare: (iso3: string) => void; onClose: () => void; onIndicator: (id: string) => void;
  onSelect: (iso3: string) => void; watching: boolean; onWatch: () => void; watchLabel: string;
}) {
  const [openSector, setOpenSector] = useState<string | null>(null);
  if (load.state === "loading") return <section className="card p-4 text-xs text-slate-500" data-testid="country-panel">Loading country…</section>;
  if (load.state === "failed" || !load.data.country) {
    return <section className="card p-4" data-testid="country-panel"><EmptyState title="Country could not be loaded">Nothing is shown in its place.</EmptyState></section>;
  }
  const { country, series, cycle, datasets, sectors, conditions, scorecard, trade, industries, pressure, analogues, projections, nowcast } = load.data;
  const byId = new Map(series.map((s) => [s.indicator.id, s]));
  const outlook = ["weo_gdp_growth", "weo_inflation"].flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
  const latestOf = (id: string) => {
    const s = byId.get(id);
    const actual = s?.points.filter((p) => !p.forecast) ?? [];
    return s && actual.length ? { s, p: actual[actual.length - 1] } : null;
  };
  const inCompare = compare.includes(country.iso3);

  return (
    <section className="card p-4" data-testid="country-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="section-title">{country.name}</h2>
          <div className="text-xs text-slate-600">
            {country.isAggregate ? "Country group" : [country.region, country.incomeGroup].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs print:hidden">
          <button type="button" data-testid="watch-button" disabled={watching} onClick={onWatch} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:text-slate-400">
            {watching ? `Watching ${watchLabel.toLowerCase()}` : `Watch ${watchLabel.toLowerCase()}`}
          </button>
          <button type="button" onClick={() => onCompare(country.iso3)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
            {inCompare ? "Remove from comparison" : "Add to comparison"}
          </button>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Close</button>
        </div>
      </div>

      {series.length === 0 ? (
        <div className="mt-3"><EmptyState title="No indicators on file for this economy" /></div>
      ) : (
        <>
          <div className="mt-3 rounded-lg border border-slate-200 p-3" data-testid="cycle-position">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Growth cycle position</span>
              <InfoStateBadge state="derived" />
            </div>
            {cycle ? (
              <p className="mt-1 text-sm text-slate-800">
                <span className="font-semibold">{CYCLE_LABELS[cycle.phase].label}.</span> {CYCLE_LABELS[cycle.phase].detail}: {cycle.growth.toFixed(1)}% in {cycle.year},
                against {cycle.previous.toFixed(1)}% the year before and a {cycle.averageYears}-year average of {cycle.average.toFixed(1)}%.
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-600">Not calculated: fewer than seven years of IMF growth figures are on file for this economy.</p>
            )}
            <details className="mt-1 text-xs text-slate-600">
              <summary className="cursor-pointer text-slate-500">How this is worked out</summary>
              <p className="mt-1">{CYCLE_METHOD}</p>
            </details>
          </div>

          <ConditionsPanel items={conditions} onIndicator={onIndicator} />
          <NowcastPanel nowcast={nowcast} name={country.name} />
          <RegimePanel key={`regime-${country.iso3}`} iso3={country.iso3} name={country.name} />

          <div className="mt-3 space-y-3" data-testid="country-indicators">
            {INDICATOR_CATEGORIES.filter((category) => category !== "Structure").map((category) => {
              const tiles = series.filter((s) => s.indicator.category === category).flatMap((s) => {
                const actual = s.points.filter((p) => !p.forecast);
                const shown = s.indicator.infoState === "forecast" ? s.points.find((p) => p.forecast) ?? actual[actual.length - 1] : actual[actual.length - 1];
                return shown ? [{ s, shown }] : [];
              });
              if (tiles.length === 0) return null;
              return (
                <div key={category}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{category}</div>
                  <div className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {tiles.map(({ s, shown }) => (
                      <button key={s.indicator.id} type="button" onClick={() => onIndicator(s.indicator.id)} title="Show this indicator for all countries" className="rounded-lg border border-slate-200 p-3 text-left hover:border-slate-400">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs text-slate-600">{s.indicator.short}</div>
                          <InfoStateBadge state={shown.forecast ? "forecast" : s.indicator.infoState === "forecast" ? "estimated" : s.indicator.infoState} className="scale-90" />
                        </div>
                        <div className="mt-1 flex items-end justify-between gap-2">
                          <div>
                            <div className="text-lg font-semibold text-slate-900">{formatIndicator(s.indicator.format, shown.value)}</div>
                            <div className="text-[11px] text-slate-500">{formatWorldPeriod(shown.period, s.frequency)} · {s.unit}</div>
                          </div>
                          <Sparkline points={s.points.slice(-30)} />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <PressurePanel checks={pressure} onIndicator={onIndicator} />
          <ScorecardPanel card={scorecard} name={country.name} onIndicator={onIndicator} />

          {outlook.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-800">Growth and inflation, with the IMF&apos;s projections</h3>
                <InfoStateBadge state="forecast" />
              </div>
              <SeriesChart
                testId="outlook-chart"
                series={outlook.map((s) => ({ key: s.indicator.id, label: s.indicator.short, points: s.points.filter((p) => p.period >= "2010-01-01") }))}
                frequency="annual"
                format={indicatorFormatter("percent")}
                height={240}
                zeroLine
              />
            </div>
          )}

          <ProjectionsPanel rows={projections} />
          <AnaloguesPanel data={analogues} name={country.name} />
          <TradePanel trade={trade} onSelect={onSelect} />
          <IndustriesPanel items={industries} />

          <div className="mt-4" data-testid="country-structure">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-800">Structure of output, and the industry profiles in each part</h3>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Shares of GDP are the World Bank&apos;s for this economy. The profiles listed under each sector are placed there through NAICS and its
              link to the international classification (ISIC); the profile data itself is for the United States only.
            </p>
            <div className="mt-2 space-y-2">
              {sectors.map((sec) => {
                const text = SECTOR_TEXT[sec.sector];
                const latest = latestOf(text.indicator);
                const open = openSector === sec.sector;
                return (
                  <div key={sec.sector} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-medium text-slate-800">{text.label}</span>
                      <span className="text-slate-700">
                        {latest ? `${formatIndicator("percent", latest.p.value)} of GDP in ${formatWorldPeriod(latest.p.period, "annual")}` : "No share on file"}
                      </span>
                    </div>
                    {latest && (
                      <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100" aria-hidden="true">
                        <div className="h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(100, latest.p.value))}%`, background: "#257de0" }} />
                      </div>
                    )}
                    <button type="button" aria-expanded={open} className="mt-2 text-xs font-medium text-slate-600 underline-offset-2 hover:underline" onClick={() => setOpenSector(open ? null : sec.sector)}>
                      {open ? "Hide" : "Show"} {sec.profiles.length} industry profile{sec.profiles.length === 1 ? "" : "s"}
                    </button>
                    {open && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {sec.profiles.map((p) => (
                          <Link key={p.id} href={`/?industry=${encodeURIComponent(p.id)}#live-console`} className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800 hover:bg-slate-50">
                            {p.name}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {datasets.filter((d) => series.some((s) => s.indicator.dataset === d.id)).map((d) => <SourceLine key={d.id} dataset={d} />)}
        </>
      )}
    </section>
  );
}

function CompareSection({
  load, indicator, selected, options, onToggle
}: {
  load: Load<CompareResult>; indicator: Indicator; selected: string[]; options: CountryValue[]; onToggle: (iso3: string) => void;
}) {
  const [indexed, setIndexed] = useState(false);
  const [pick, setPick] = useState("");
  const data = load.state === "done" ? load.data : null;
  const rebased = useMemo(() => (indexed && data ? indexSeries(data.series) : null), [indexed, data]);
  const shown = rebased ? rebased.series : data?.series ?? [];
  const frequency = shown[0]?.frequency ?? "annual";
  const format = rebased ? (v: number) => v.toFixed(0) : indicatorFormatter(indicator.format);
  const nameOf = (iso3: string) => options.find((o) => o.iso3 === iso3)?.name ?? data?.series.find((s) => s.country.iso3 === iso3)?.country.name ?? iso3;
  const missing = data ? selected.filter((c) => !data.series.some((s) => s.country.iso3 === c)) : [];
  const periods = [...new Set(shown.flatMap((s) => s.points.map((p) => p.period)))].sort().slice(-8);

  return (
    <section className="card p-4" data-testid="compare-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="section-title">Compare: {indicator.short}</h2>
            <InfoStateBadge state={rebased ? "derived" : indicator.infoState} />
          </div>
          <p className="mt-1 text-xs text-slate-600">Up to {MAX_COMPARE} economies on one axis. Change the indicator at the top of the page.</p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input type="checkbox" data-testid="indexed-toggle" checked={indexed} onChange={(e) => setIndexed(e.target.checked)} />
          Index to 100 at the first shared period
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {selected.map((iso3, i) => (
          <span key={iso3} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white py-0.5 pl-2 pr-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: data?.series.some((s) => s.country.iso3 === iso3) ? SERIES_COLORS[data.series.findIndex((s) => s.country.iso3 === iso3)] : "#cbd5e1" }} />
            <span className="text-slate-800">{nameOf(iso3)}</span>
            <button type="button" aria-label={`Remove ${nameOf(iso3)}`} className="px-1 text-slate-400 hover:text-rose-600" onClick={() => onToggle(iso3)}>×</button>
            <span className="sr-only">series {i + 1}</span>
          </span>
        ))}
        {selected.length < MAX_COMPARE && (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const match = options.find((o) => o.name.toLowerCase() === pick.trim().toLowerCase() || o.iso3 === pick.trim().toUpperCase());
              if (match && !selected.includes(match.iso3)) onToggle(match.iso3);
              setPick("");
            }}
          >
            <input list="world-countries" aria-label="Add an economy to compare" placeholder="Add an economy" value={pick} onChange={(e) => setPick(e.target.value)} className="w-44 rounded-lg border border-slate-300 px-2 py-1" />
            <datalist id="world-countries">{options.map((o) => <option key={o.iso3} value={o.name} />)}</datalist>
            <button type="submit" className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-50">Add</button>
          </form>
        )}
      </div>

      <div className="mt-3">
        {selected.length === 0 && <EmptyState title="No economies selected">Add one above, or select a tile and choose &quot;Add to comparison&quot;.</EmptyState>}
        {selected.length > 0 && load.state === "loading" && <div className="text-xs text-slate-500">Loading series…</div>}
        {selected.length > 0 && load.state === "failed" && <EmptyState title="Series could not be loaded">Nothing is shown in its place.</EmptyState>}
        {data && selected.length > 0 && shown.length === 0 && (
          <EmptyState title="No values on file">
            {indexed && data.series.length > 0 ? "These economies have no period in common, so they cannot be indexed together." : "None of the selected economies has this indicator."}
          </EmptyState>
        )}
        {data && shown.length > 0 && (
          <>
            {rebased && <div className="mb-1 text-xs text-slate-600">Each line is its own value divided by its {formatWorldPeriod(rebased.base, frequency)} value, times 100. Calculated here.</div>}
            <SeriesChart testId="compare-chart" series={shown.map((s) => ({ key: s.country.iso3, label: s.country.name, points: s.points }))} frequency={frequency} format={format} zeroLine={!rebased && shown.some((s) => s.points.some((p) => p.value < 0))} />
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs" data-testid="compare-table">
                <thead className="text-slate-500">
                  <tr><th className="py-1 pr-3">Economy</th>{periods.map((p) => <th key={p} className="px-2 py-1 text-right">{formatWorldPeriod(p, frequency)}</th>)}</tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <tr key={s.country.iso3} className="border-t border-slate-100">
                      <td className="py-1 pr-3 font-medium text-slate-800">{s.country.name}</td>
                      {periods.map((p) => {
                        const point = s.points.find((x) => x.period === p);
                        return <td key={p} className={classNames("px-2 py-1 text-right tabular-nums", point?.forecast && "italic text-violet-800")} title={point?.forecast ? "Projection" : undefined}>{point ? format(point.value) : "—"}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {missing.length > 0 && <div className="mt-2 text-xs text-amber-800">No values on file for: {missing.map(nameOf).join(", ")}.</div>}
            <SourceLine dataset={data.dataset} extra="A dash means no value is on file for that period." />
          </>
        )}
      </div>
    </section>
  );
}

const CHANGE_KIND = { policy_rate: "Policy rate", commodity: "Commodity", unusual: "Unusual move", revision: "Revision", refresh: "Refresh" } as const;

function PulseSection({ load, onSelect }: { load: Load<WorldPulse>; onSelect: (iso3: string) => void }) {
  const [filter, setFilter] = useState("");
  if (load.state === "loading") return <section className="card p-4 text-xs text-slate-500">Loading recent changes…</section>;
  if (load.state === "failed") return <section className="card p-4"><EmptyState title="Recent changes could not be loaded">Nothing is shown in its place.</EmptyState></section>;
  if (load.data.status === "not_connected") return null; // the page already says so once
  const { changes, commodities, commodityDataset, datasets } = load.data;
  const list = commodities.filter((c) => c.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const pct = (v: number | null) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`);
  const hasRevisions = changes.some((c) => c.kind === "revision");

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="card p-4" data-testid="changes-panel">
        <div className="flex items-center gap-2">
          <h2 className="section-title">What changed</h2>
          <InfoStateBadge state="derived" />
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Policy rate moves in the two newest months on file, commodity prices that moved 5% or more in a month, and values the publishers
          revised in the last 60 days. Calculated from stored values; no interpretation added.
        </p>
        {changes.length === 0 ? (
          <div className="mt-3"><EmptyState title="Nothing to report">No moves of that size are on file.</EmptyState></div>
        ) : (
          <ul className="mt-3 max-h-[420px] space-y-1.5 overflow-auto pr-1 text-xs">
            {changes.map((c, i) => (
              <li key={i} className="rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  {c.countryIso3 ? (
                    <button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => onSelect(c.countryIso3!)}>{c.title}</button>
                  ) : (
                    <span className="font-medium text-slate-900">{c.title}</span>
                  )}
                  <span className="shrink-0 rounded-full border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">{CHANGE_KIND[c.kind]}</span>
                </div>
                <div className="mt-0.5 text-slate-600">{c.detail}</div>
              </li>
            ))}
          </ul>
        )}
        {!hasRevisions && <p className="mt-2 text-[11px] text-slate-500">No revisions are listed because none has been recorded in the last 60 days. Revisions appear once a dataset has been loaded more than once.</p>}
        <div className="mt-2 text-[11px] text-slate-500">
          Data on file: {datasets.map((d) => `${d.name} (${d.lastSuccess ? `refreshed ${d.lastSuccess.slice(0, 10)}${d.isStale ? ", overdue" : ""}` : "never loaded"})`).join("; ")}.
        </div>
      </section>

      <section className="card p-4" data-testid="commodities-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="section-title">Commodity prices</h2>
            <InfoStateBadge state="observed" />
          </div>
          <input aria-label="Filter commodities" placeholder="Filter, e.g. oil" value={filter} onChange={(e) => setFilter(e.target.value)} className="w-40 rounded-lg border border-slate-300 px-2 py-1 text-xs" />
        </div>
        <p className="mt-1 text-xs text-slate-600">Monthly world prices in nominal US dollars, not adjusted for inflation. The changes are calculated here.</p>
        {commodities.length === 0 ? (
          <div className="mt-3"><EmptyState title="No commodity prices on file">Run <code>m360 ingest commodities</code>.</EmptyState></div>
        ) : (
          <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr><th className="px-3 py-2">Commodity</th><th className="px-3 py-2 text-right">Price</th><th className="px-3 py-2 text-right">1 month</th><th className="px-3 py-2 text-right">1 year</th><th className="px-3 py-2">2 years</th></tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.key} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 text-slate-900">{c.name.replace(/, world price$/, "")}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums" title={`${c.unit}, ${formatWorldPeriod(c.latest.period, "monthly")}`}>{formatIndicator("price", c.latest.value)} <span className="text-slate-400">{c.unit.replace("USD per ", "/")}</span></td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pct(c.monthChange)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pct(c.yearChange)}</td>
                    <td className="px-3 py-1"><Sparkline points={c.recent} width={80} height={20} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <SourceLine dataset={commodityDataset} extra={commodities[0] ? `Latest month: ${formatWorldPeriod(commodities.map((c) => c.latest.period).sort().pop()!, "monthly")}.` : undefined} />
      </section>
    </div>
  );
}
