"use client";

import geo from "../../data/geo/world_110m.json";
import { ScaleBin, binFor } from "../../lib/world";

const NO_VALUE = "#e2e8f0";
type Shape = { iso3: string | null; name: string; d: string };

/**
 * Countries filled by value. Outlines are Natural Earth 1:110m in an equal-area projection, so
 * a country's size on screen matches its land area. Small states are too small to see here; the
 * tiles and the table show every economy.
 */
export default function WorldMap({
  values, bins, selected, highlighted, onHover, onSelect
}: {
  values: Map<string, { shown: number; label: string }>;
  bins: ScaleBin[];
  selected: string | null;
  highlighted: string[];
  onHover: (iso3: string | null) => void;
  onSelect: (iso3: string) => void;
}) {
  const shapes = geo.countries as Shape[];
  // Draw the selected and highlighted outlines last so their borders are not covered by neighbors.
  const weight = (s: Shape) => (s.iso3 === selected ? 2 : s.iso3 && highlighted.includes(s.iso3) ? 1 : 0);
  const ordered = [...shapes].sort((a, b) => weight(a) - weight(b));
  return (
    <div data-testid="world-map">
      <svg viewBox={`0 0 ${geo.width} ${geo.height}`} className="h-auto w-full" role="img" aria-label="World map colored by the selected indicator. The table view lists every value.">
        <path d={geo.outline} fill="#f8fafc" stroke="#e2e8f0" />
        {ordered.map((s, i) => {
          const v = s.iso3 ? values.get(s.iso3) : undefined;
          const w = weight(s);
          return (
            <path
              key={`${s.iso3 ?? s.name}-${i}`}
              d={s.d}
              data-iso3={s.iso3 ?? undefined}
              fill={v ? binFor(bins, v.shown)?.color ?? NO_VALUE : NO_VALUE}
              stroke={w === 2 ? "#0f172a" : w === 1 ? "#475569" : "#ffffff"}
              strokeWidth={w === 2 ? 1.6 : w === 1 ? 1.1 : 0.5}
              className={v ? "cursor-pointer" : undefined}
              onMouseEnter={() => onHover(v && s.iso3 ? s.iso3 : null)}
              onMouseLeave={() => onHover(null)}
              onClick={() => v && s.iso3 && onSelect(s.iso3)}
            >
              <title>{v ? `${s.name}: ${v.label}` : `${s.name}: no value`}</title>
            </path>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: NO_VALUE }} /> No value on file</span>
        <span>Outlines: {geo.source}. {geo.projection} projection. Borders are the map maker&apos;s and imply no position on any territory.</span>
      </div>
    </div>
  );
}
