"use client";

import { useState } from "react";
import { DatasetInfo } from "../../lib/observedTypes";
import { Condition, CONDITIONS_METHOD, CountryIndustries, CountryTrade, formatIndicator, formatWorldPeriod, plainUnit, Scorecard, TradeSide } from "../../lib/world";
import { InfoStateBadge } from "../common/InfoState";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumSignificantDigits: 3 });
const ARROW = { up: "↑", down: "↓", flat: "→" } as const;

function Source({ dataset, note }: { dataset: DatasetInfo | null; note?: string }) {
  if (!dataset) return null;
  return (
    <div className="mt-2 text-[11px] text-slate-500">
      Source: <a className="underline" href={dataset.sourceUrl} target="_blank" rel="noreferrer">{dataset.attribution}</a>, {dataset.name}.{" "}
      {dataset.lastSuccess ? `Last refreshed ${dataset.lastSuccess.slice(0, 10)}. ` : ""}{note}
    </div>
  );
}

/** Latest monthly and quarterly readings, each beside a year earlier and its own ten-year average. */
export function ConditionsPanel({ items, onIndicator }: { items: Condition[]; onIndicator: (id: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-3" data-testid="country-conditions">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Where things stand now</span>
        <InfoStateBadge state="derived" />
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((c) => {
          const fmt = (v: number) => formatIndicator(c.indicator.format, v);
          return (
            <button key={c.id} type="button" onClick={() => onIndicator(c.indicator.id)} title="Show this indicator for all countries" className="rounded-lg border border-slate-200 p-2.5 text-left hover:border-slate-400">
              <div className="text-xs text-slate-600">{c.label}: {c.indicator.short.toLowerCase()}</div>
              <div className="mt-0.5 text-lg font-semibold text-slate-900">
                {fmt(c.value)} {c.direction && <span className="text-sm font-medium text-slate-600" aria-hidden="true">{ARROW[c.direction]}</span>}
              </div>
              <div className="text-[11px] text-slate-500">
                {formatWorldPeriod(c.period, c.frequency)}
                {c.yearAgo != null && ` · ${c.direction === "flat" ? "unchanged from" : c.direction === "up" ? "up from" : "down from"} ${fmt(c.yearAgo)} a year earlier`}
                {c.average != null && ` · ten-year average ${fmt(c.average)}`}
              </div>
            </button>
          );
        })}
      </div>
      <details className="mt-1 text-xs text-slate-600">
        <summary className="cursor-pointer text-slate-500">How to read this</summary>
        <p className="mt-1">{CONDITIONS_METHOD}</p>
      </details>
    </div>
  );
}

const SCORE_FIRST = 12;

/** The country's latest values beside the middle value of its peer group, with its rank in the group. */
export function ScorecardPanel({ card, name, onIndicator }: { card: Scorecard | null; name: string; onIndicator: (id: string) => void }) {
  const [all, setAll] = useState(false);
  if (!card) return null;
  const rows = all ? card.rows : card.rows.slice(0, SCORE_FIRST);
  return (
    <div className="mt-4" data-testid="country-scorecard">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">{name} beside its peers: {card.group}</h3>
        <InfoStateBadge state="derived" />
      </div>
      <p className="mt-1 text-xs text-slate-600">
        Peers are the economies the World Bank puts in the same {card.basis}. The middle value and the rank are calculated here from each economy&apos;s latest
        published figure. Rank 1 is the highest value, which is not always the best one.
      </p>
      <div className="mt-2 overflow-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr><th className="px-3 py-2">Indicator</th><th className="px-3 py-2 text-right">{name}</th><th className="px-3 py-2 text-right">Peer middle</th><th className="px-3 py-2">Rank</th><th className="px-3 py-2">Position in group (low to high)</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const position = r.peers > 1 ? ((r.peers - r.rank) / (r.peers - 1)) * 100 : 50;
              return (
                <tr key={r.indicator.id} className="border-t border-slate-100">
                  <td className="px-3 py-1.5">
                    <button type="button" className="text-left font-medium text-slate-900 underline-offset-2 hover:underline" onClick={() => onIndicator(r.indicator.id)}>{r.indicator.short}</button>
                    <span className="ml-1 text-slate-500">{formatWorldPeriod(r.period, r.frequency)}</span>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatIndicator(r.indicator.format, r.value)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{formatIndicator(r.indicator.format, r.peerMedian)}</td>
                  <td className="px-3 py-1.5 tabular-nums text-slate-700">{r.rank} of {r.peers}</td>
                  <td className="px-3 py-1.5">
                    <div className="relative h-2 w-40 rounded-full bg-slate-100" role="img" aria-label={`Rank ${r.rank} of ${r.peers}`}>
                      <div className="absolute top-0 h-2 w-px bg-slate-400" style={{ left: "50%" }} />
                      <div className="absolute -top-[3px] h-[14px] w-[14px] -translate-x-1/2 rounded-full border-2 border-white" style={{ left: `${position}%`, background: "#257de0" }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {card.rows.length > SCORE_FIRST && (
        <button type="button" className="mt-1 text-xs font-medium text-slate-600 underline-offset-2 hover:underline" onClick={() => setAll((a) => !a)}>
          {all ? "Show fewer" : `Show all ${card.rows.length} indicators`}
        </button>
      )}
    </div>
  );
}

function Bars({ rows, onSelect }: { rows: { key: string; label: string; value: number; share: number | null; iso3?: string }[]; onSelect?: (iso3: string) => void }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  return (
    <ul className="mt-1 space-y-1">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-xs">
          {r.iso3 && onSelect ? (
            <button type="button" className="truncate text-left text-slate-800 underline-offset-2 hover:underline" title={r.label} onClick={() => onSelect(r.iso3!)}>{r.label}</button>
          ) : (
            <span className="truncate text-slate-800" title={r.label}>{r.label}</span>
          )}
          <div className="h-2 rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-2 rounded-full" style={{ width: `${max ? (r.value / max) * 100 : 0}%`, background: "#257de0" }} />
          </div>
          <span className="tabular-nums text-slate-700">{r.share != null ? `${r.share.toFixed(1)}%` : usd.format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

function TradeColumn({ title, side, onSelect }: { title: string; side: TradeSide; onSelect: (iso3: string) => void }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-slate-800">{title}</span>
        <span className="text-sm tabular-nums text-slate-900">{side.total != null ? usd.format(side.total) : "No total on file"}</span>
      </div>
      {side.topThreeShare != null && (
        <div className="mt-1 text-xs text-slate-700">
          The largest partner takes {side.topShare!.toFixed(0)}% and the largest three {side.topThreeShare.toFixed(0)}%{side.topThreeShare >= 50 ? ": a concentrated set of partners" : ""}.
        </div>
      )}
      {side.partners.length > 0 && (
        <>
          <div className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Largest partners, share of the total</div>
          <Bars rows={side.partners.map((p) => ({ key: p.iso3, label: p.name, value: p.value, share: p.share, iso3: p.iso3 }))} onSelect={onSelect} />
        </>
      )}
      {side.products.length > 0 && (
        <>
          <div className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">By product group, share of the total</div>
          <Bars rows={side.products.slice(0, 8).map((p) => ({ key: p.code, label: p.name, value: p.value, share: p.share }))} />
        </>
      )}
    </div>
  );
}

/** Goods trade by partner and product group, as the country reported it. */
export function TradePanel({ trade, onSelect }: { trade: CountryTrade | null; onSelect: (iso3: string) => void }) {
  if (!trade) return null;
  return (
    <div className="mt-4" data-testid="country-trade">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">Who it trades with, and in what: goods, {trade.year}</h3>
        <InfoStateBadge state="observed" />
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <TradeColumn title="Exports" side={trade.exports} onSelect={onSelect} />
        <TradeColumn title="Imports" side={trade.imports} onSelect={onSelect} />
      </div>
      <Source dataset={trade.dataset} note="Goods only, as declared by this country; a partner's own figures for the same flow usually differ. Shares are calculated here. Always the newest year on file, whatever date is picked above." />
    </div>
  );
}

/** Employment and value added by broad industry (ISIC sections). */
export function IndustriesPanel({ items }: { items: CountryIndustries[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-4" data-testid="country-industries">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800">Industries: where people work and where output comes from</h3>
        <InfoStateBadge state="observed" />
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        {items.map((it) => (
          <div key={it.measure} className="rounded-lg border border-slate-200 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-slate-800">{it.measure === "employment" ? "Employment" : "Gross value added"}, {it.year}</span>
              <span className="text-xs text-slate-600">{it.total != null ? `${formatIndicator("number", plainUnit(it.total, it.unit).value)} ${plainUnit(0, it.unit).unit}` : plainUnit(0, it.unit).unit}</span>
            </div>
            <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{it.total != null ? "Share of the total" : "Level"}, largest first</div>
            <Bars rows={it.rows.slice(0, 10).map((r) => ({ key: r.code, label: `${r.title}${r.flag ? ` (${r.flag.toLowerCase()})` : ""}`, value: r.value, share: r.share }))} />
            <Source
              dataset={it.dataset}
              note={`Industries are ISIC Rev. 4 sections; shares are calculated here.${it.rows.some((r) => r.flag) ? " Letters in brackets are the publisher's flags (p provisional, b break in series, u low reliability)." : ""}`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
