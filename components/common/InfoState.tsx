import classNames from "classnames";

// The blueprint's five information states, plus two for what the app holds today.
export type InfoState =
  | "observed"
  | "derived"
  | "estimated"
  | "forecast"
  | "hypothetical"
  | "sample"
  | "curated"
  | "ai";

const STATES: Record<InfoState, { label: string; title: string; className: string }> = {
  observed: { label: "Observed", title: "A source record.", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  derived: { label: "Derived", title: "Calculated from observed data.", className: "border-sky-200 bg-sky-50 text-sky-800" },
  estimated: { label: "Estimated", title: "An inference, not a measurement.", className: "border-amber-200 bg-amber-50 text-amber-800" },
  forecast: { label: "Forecast", title: "A prediction about the future.", className: "border-violet-200 bg-violet-50 text-violet-800" },
  hypothetical: { label: "Hypothetical", title: "A scenario assumption.", className: "border-slate-300 bg-slate-100 text-slate-700" },
  sample: {
    label: "Illustrative sample",
    title: "Made-up placeholder values that show the layout. Not real data.",
    className: "border-rose-200 bg-rose-50 text-rose-800"
  },
  curated: {
    label: "Curated · uncited",
    title: "Hand-written qualitative profile. No source citations yet.",
    className: "border-amber-200 bg-amber-50 text-amber-800"
  },
  ai: {
    label: "AI-generated · unverified",
    title: "Model output based on the curated profile. Not checked against sources.",
    className: "border-violet-200 bg-violet-50 text-violet-800"
  }
};

export function InfoStateBadge({ state, className }: { state: InfoState; className?: string }) {
  const s = STATES[state];
  return (
    <span
      title={s.title}
      data-info-state={state}
      className={classNames("inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold", s.className, className)}
    >
      {s.label}
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div data-empty-state className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
      <div className="text-sm font-semibold text-slate-700">{title}</div>
      <div className="mt-1 text-xs text-slate-500">
        {children ?? "No data is on file for this industry yet. Nothing is shown rather than a generic placeholder."}
      </div>
    </div>
  );
}
