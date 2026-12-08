"use client";

import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatIndicator, formatWorldPeriod, IndicatorFormat, SERIES_COLORS, WorldPoint } from "../../lib/world";

/** A small trend line with no axes. The solid part is published values; the dashed part is projections. */
export function Sparkline({ points, width = 96, height = 28 }: { points: WorldPoint[]; width?: number; height?: number }) {
  if (points.length < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * (width - 4) + 2, height - 3 - ((p.value - min) / span) * (height - 6)] as const);
  const firstForecast = points.findIndex((p) => p.forecast);
  const split = firstForecast < 0 ? points.length : firstForecast;
  const path = (pts: (readonly [number, number])[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [ex, ey] = xy[xy.length - 1];
  return (
    <svg width={width} height={height} aria-hidden="true" className="shrink-0">
      {split > 1 && <polyline points={path(xy.slice(0, split))} fill="none" stroke="#257de0" strokeWidth={1.5} strokeLinejoin="round" />}
      {split < points.length && (
        <polyline points={path(xy.slice(Math.max(0, split - 1)))} fill="none" stroke="#257de0" strokeWidth={1.5} strokeDasharray="3 3" strokeLinejoin="round" />
      )}
      <circle cx={ex} cy={ey} r={2.5} fill="#257de0" stroke="#fff" strokeWidth={1} />
    </svg>
  );
}

export interface ChartSeries {
  key: string;
  label: string;
  points: WorldPoint[];
}

/**
 * Lines on one shared axis. Each series is drawn solid for published values and dashed for
 * projections; the dashed segment starts at the last published point so the line stays joined.
 */
export function SeriesChart({
  series, frequency, format, height = 280, zeroLine = false, testId
}: {
  series: ChartSeries[];
  frequency: string;
  format: (value: number) => string;
  height?: number;
  zeroLine?: boolean;
  testId?: string;
}) {
  const periods = [...new Set(series.flatMap((s) => s.points.map((p) => p.period)))].sort();
  const rows = periods.map((period) => {
    const row: Record<string, string | number> = { period };
    for (const s of series) {
      const i = s.points.findIndex((p) => p.period === period);
      if (i < 0) continue;
      const p = s.points[i];
      if (!p.forecast) row[s.key] = p.value;
      if (p.forecast || s.points[i + 1]?.forecast) row[`${s.key}__f`] = p.value;
    }
    return row;
  });
  const hasForecast = series.some((s) => s.points.some((p) => p.forecast));
  const label = (period: string) => formatWorldPeriod(period, frequency);
  return (
    <div data-testid={testId}>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#e2e8f0" strokeDasharray="0" vertical={false} />
          <XAxis dataKey="period" tickFormatter={label} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={{ stroke: "#cbd5e1" }} minTickGap={32} />
          <YAxis tickFormatter={format} tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} width={64} domain={["auto", "auto"]} />
          {zeroLine && <ReferenceLine y={0} stroke="#94a3b8" />}
          <Tooltip
            labelFormatter={(p) => label(String(p))}
            formatter={(value, name) => {
              const key = String(name);
              const s = series.find((x) => x.key === key.replace(/__f$/, ""));
              return [format(Number(value)), `${s?.label ?? key}${key.endsWith("__f") ? " (projection)" : ""}`];
            }}
            // A point where the solid and dashed segments meet would otherwise be listed twice.
            itemSorter={(item) => String(item.name)}
            filterNull
            contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }}
          />
          {series.length > 1 && (
            <Legend
              payload={series.map((s, i) => ({ value: s.label, type: "line", color: SERIES_COLORS[i % SERIES_COLORS.length], id: s.key }))}
              formatter={(value) => <span style={{ color: "#334155" }}>{value}</span>}
              wrapperStyle={{ fontSize: 12 }}
            />
          )}
          {series.map((s, i) => (
            <Line key={s.key} dataKey={s.key} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          ))}
          {hasForecast &&
            series.map((s, i) => (
              <Line key={`${s.key}__f`} dataKey={`${s.key}__f`} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} legendType="none" />
            ))}
        </LineChart>
      </ResponsiveContainer>
      {hasForecast && <div className="mt-1 text-[11px] text-slate-500">Dashed lines are the publisher&apos;s projections, not measurements.</div>}
    </div>
  );
}

export const indicatorFormatter = (format: IndicatorFormat) => (value: number) => formatIndicator(format, value);
