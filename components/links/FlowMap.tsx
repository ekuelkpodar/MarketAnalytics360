"use client";

import geo from "../../data/geo/world_110m.json";

type Shape = { iso3: string | null; name: string; d: string };
export interface Arc { from: string; to: string; value: number; label: string }

/** The middle of each country's largest outline, in the map's own coordinates. */
const centres: Map<string, [number, number]> = (() => {
  const out = new Map<string, [number, number]>();
  for (const s of geo.countries as Shape[]) {
    if (!s.iso3) continue;
    let best: { area: number; c: [number, number] } | null = null;
    for (const ring of s.d.split("M").filter(Boolean)) {
      const n = ring.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, sx = 0, sy = 0;
      for (let i = 0; i + 1 < n.length; i += 2) {
        x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]);
        sx += n[i]; sy += n[i + 1];
      }
      const count = Math.floor(n.length / 2);
      const area = (x1 - x0) * (y1 - y0);
      if (count > 2 && (!best || area > best.area)) best = { area, c: [sx / count, sy / count] };
    }
    if (best) out.set(s.iso3, best.c);
  }
  return out;
})();

export const drawable = (iso3: string) => centres.has(iso3);

/**
 * Lines between economies, thicker for larger flows. Economies too small to appear on a map at
 * this scale cannot be drawn; the caller says how many were left out and lists them in a table.
 */
export default function FlowMap({ arcs, focus, color, onSelect }: { arcs: Arc[]; focus: string | null; color: string; onSelect: (iso3: string) => void }) {
  const shown = arcs.filter((a) => centres.has(a.from) && centres.has(a.to));
  const max = Math.max(...shown.map((a) => a.value), 1);
  const ends = new Set(shown.flatMap((a) => [a.from, a.to]));
  return (
    <div data-testid="flow-map">
      <svg viewBox={`0 0 ${geo.width} ${geo.height}`} className="h-auto w-full" role="img" aria-label="World map with lines for the largest goods trade flows. The table lists every flow drawn.">
        <path d={geo.outline} fill="#f8fafc" stroke="#e2e8f0" />
        {(geo.countries as Shape[]).map((s, i) => (
          <path
            key={`${s.iso3 ?? s.name}-${i}`} d={s.d} data-iso3={s.iso3 ?? undefined}
            fill={s.iso3 === focus ? "#94a3b8" : s.iso3 && ends.has(s.iso3) ? "#cbd5e1" : "#e2e8f0"} stroke="#ffffff" strokeWidth={0.5}
            className="cursor-pointer" onClick={() => s.iso3 && onSelect(s.iso3)}
          >
            <title>{s.name}</title>
          </path>
        ))}
        {[...shown].sort((a, b) => a.value - b.value).map((a) => {
          const [x1, y1] = centres.get(a.from)!;
          const [x2, y2] = centres.get(a.to)!;
          // Bend each line to one side so flows in opposite directions do not overlap.
          const dx = x2 - x1, dy = y2 - y1;
          const cx = (x1 + x2) / 2 - dy * 0.18, cy = (y1 + y2) / 2 + dx * 0.18;
          return (
            <path key={`${a.from}-${a.to}`} data-arc={`${a.from}-${a.to}`} d={`M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`}
              fill="none" stroke={color} strokeOpacity={0.6} strokeLinecap="round" strokeWidth={0.8 + 6 * Math.sqrt(a.value / max)}>
              <title>{a.label}</title>
            </path>
          );
        })}
        {[...ends].map((iso3) => {
          const [x, y] = centres.get(iso3)!;
          return <circle key={iso3} cx={x} cy={y} r={iso3 === focus ? 3.5 : 2} fill="#0f172a" pointerEvents="none" />;
        })}
      </svg>
      <div className="mt-1 text-[11px] text-slate-500">
        Line width follows the value of the flow. Outlines: {geo.source}. Borders are the map maker&apos;s and imply no position on any territory.
      </div>
    </div>
  );
}
