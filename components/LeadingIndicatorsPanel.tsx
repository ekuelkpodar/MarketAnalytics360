import { IndicatorSet } from "../lib/domainTypes";
import { EmptyState } from "./common/InfoState";

export default function LeadingIndicatorsPanel({ indicators }: { indicators: IndicatorSet | null }) {
  if (!indicators) {
    return (
      <div className="card p-4">
        <div className="text-sm uppercase tracking-wide text-slate-500">Leading Indicators</div>
        <div className="mt-3">
          <EmptyState title="No leading indicators defined yet" />
        </div>
      </div>
    );
  }

  const grouped = indicators.leadingIndicators.reduce<Record<string, typeof indicators.leadingIndicators>>(
    (acc, ind) => {
      acc[ind.category] = acc[ind.category] ?? [];
      acc[ind.category].push(ind);
      return acc;
    },
    {}
  );

  return (
    <div className="card p-4">
      <div className="text-sm uppercase tracking-wide text-slate-500">Leading Indicators</div>
      <p className="text-xs text-slate-500">Definitions only. No data series are connected yet, so no charts are shown.</p>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        {Object.entries(grouped).map(([category, inds]) => (
          <div key={category} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <div className="text-sm font-semibold text-slate-800">{category}</div>
            <div className="mt-2 space-y-3">
              {inds.map((ind) => (
                <div key={ind.name} className="rounded-lg border border-slate-100 bg-white p-3 shadow-sm">
                  <div className="text-sm font-semibold text-slate-800">{ind.name}</div>
                  <div className="text-xs text-slate-600">{ind.description}</div>
                  <div className="mt-1 text-xs text-slate-500">Why leading: {ind.rationale}</div>
                  {ind.proxy && <div className="mt-1 text-xs text-slate-500">Suggested proxy: {ind.proxy}</div>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
