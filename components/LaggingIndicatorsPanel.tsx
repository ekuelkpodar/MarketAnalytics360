import { IndicatorSet } from "../lib/domainTypes";
import { EmptyState } from "./common/InfoState";

export default function LaggingIndicatorsPanel({ indicators }: { indicators: IndicatorSet | null }) {
  if (!indicators) {
    return (
      <div className="card p-4">
        <div className="text-sm uppercase tracking-wide text-slate-500">Lagging Indicators</div>
        <div className="mt-3">
          <EmptyState title="No lagging indicators defined yet" />
        </div>
      </div>
    );
  }

  return (
    <div className="card p-4">
      <div className="text-sm uppercase tracking-wide text-slate-500">Lagging Indicators</div>
      <p className="text-xs text-slate-500">Definitions only. No data series are connected yet, so no charts are shown.</p>
      <div className="mt-2 grid gap-3 md:grid-cols-3">
        {indicators.laggingIndicators.map((ind) => (
          <div key={ind.name} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <div className="text-sm font-semibold text-slate-800">{ind.name}</div>
            <div className="text-xs text-slate-600">{ind.description}</div>
            <div className="mt-1 text-xs text-slate-500">Why lagging: {ind.rationale}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
