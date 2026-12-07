import { useEffect, useState } from "react";
import classNames from "classnames";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AnnualBlock, DatasetInfo, IndustryObserved, NaicsBlock, NaicsFit, ObservedSeries, ValueAddedBlock } from "../lib/observedTypes";
import { displayUnit, isDollarAmount, formatPeriod, formatValue, MEASURE_LABELS, noiseText, yearOverYear } from "../lib/observedFormat";
import { EmptyState, InfoStateBadge } from "./common/InfoState";

const FIT_TEXT: Record<NaicsFit, { label: string; detail: string; className: string }> = {
  exact: { label: "Exact match", detail: "This NAICS category matches the profile.", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  partial: { label: "Partial match", detail: "This NAICS category covers only part of the profile.", className: "border-amber-200 bg-amber-50 text-amber-800" },
  proxy: { label: "Proxy", detail: "No NAICS category exists for this profile. This is the closest one; it does not describe the same set of companies.", className: "border-rose-200 bg-rose-50 text-rose-800" }
};

type Load = { state: "loading" } | { state: "failed" } | { state: "done"; data: IndustryObserved };

export default function ObservedDataPanel({ industryId }: { industryId: string }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [activeCode, setActiveCode] = useState<string | null>(null);

  useEffect(() => {
    // The parent remounts this panel (key = industry id), so it always starts in "loading".
    let cancelled = false;
    fetch(`/api/industries/${encodeURIComponent(industryId)}/observed`)
      .then(async (res) => {
        const data = (await res.json()) as IndustryObserved;
        if (!cancelled) setLoad(res.ok && data.status !== "error" ? { state: "done", data } : { state: "failed" });
      })
      .catch(() => !cancelled && setLoad({ state: "failed" }));
    return () => {
      cancelled = true;
    };
  }, [industryId]);

  return (
    <div className="card p-4" data-testid="observed-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm uppercase tracking-wide text-slate-500">Observed data</div>
          <div className="text-sm text-slate-700">U.S. employment, establishments and wages by NAICS industry</div>
        </div>
        {load.state === "done" && load.data.status === "ok" && <InfoStateBadge state="observed" />}
      </div>
      <div className="mt-3">
        {load.state === "loading" && <div className="text-xs text-slate-500">Loading observed data...</div>}
        {load.state === "failed" && <EmptyState title="Observed data could not be loaded">The data service returned an error. Nothing is shown in its place.</EmptyState>}
        {load.state === "done" && <Body data={load.data} activeCode={activeCode} onSelect={setActiveCode} />}
      </div>
    </div>
  );
}

function Body({ data, activeCode, onSelect }: { data: IndustryObserved; activeCode: string | null; onSelect: (code: string) => void }) {
  if (data.status === "not_connected") {
    return (
      <EmptyState title="Data backend not connected">
        Set <code>DATABASE_URL</code> on the server and run the ingestion pipeline (see README) to show observed series here.
      </EmptyState>
    );
  }
  if (data.status === "unmapped") {
    return <EmptyState title="No official statistics category for this profile">{data.mappingNote ?? "This profile has no NAICS equivalent."}</EmptyState>;
  }

  const withData = data.naics.filter((n) => n.series.length > 0);
  const active = data.naics.find((n) => n.code === activeCode) ?? withData[0] ?? data.naics[0];
  const ds = data.dataset;

  return (
    <div className="space-y-3">
      {ds?.isStale && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="stale-warning">
          <span className="font-semibold">This data may be out of date.</span>{" "}
          {ds.lastSuccess
            ? `It was last refreshed on ${ds.lastSuccess.slice(0, 10)}, more than ${ds.staleAfterDays} days ago.`
            : "It has never been refreshed successfully."}
        </div>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="NAICS categories mapped to this profile">
        {data.naics.map((n) => (
          <button
            key={n.code}
            role="tab"
            aria-selected={n.code === active.code}
            onClick={() => onSelect(n.code)}
            className={classNames(
              "rounded-lg border px-3 py-1.5 text-left text-xs",
              n.code === active.code ? "border-primary bg-primary/5 text-slate-900" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            )}
          >
            <span className="font-semibold">NAICS {n.code}</span> {n.title}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className={classNames("rounded-full border px-2 py-0.5 font-semibold", FIT_TEXT[active.fit].className)}>{FIT_TEXT[active.fit].label}</span>
        <span>{FIT_TEXT[active.fit].detail}</span>
      </div>
      {data.mappingNote && <p className="text-xs text-slate-600">{data.mappingNote}</p>}

      {active.series.length === 0 ? (
        <EmptyState title={`No published values for NAICS ${active.code}`}>
          The source holds no disclosed national values for this category. Nothing is estimated in their place.
        </EmptyState>
      ) : (
        <NaicsCharts block={active} />
      )}

      {ds && (
        <div className="border-t border-slate-100 pt-2 text-xs text-slate-500" data-testid="observed-source">
          Source: {ds.attribution},{" "}
          <a className="underline" href={ds.methodologyUrl ?? ds.sourceUrl} target="_blank" rel="noreferrer">
            {ds.name}
          </a>
          . NAICS {data.naicsVersion}. {ds.lastSuccess ? `Last refreshed ${ds.lastSuccess.slice(0, 10)}.` : "Never refreshed."} Published {ds.refreshCadence.toLowerCase()}.
          The publisher does not state a release date in these files, so the date each value was retrieved is recorded instead.
        </div>
      )}

      {data.annualDataset && active.annual && <AnnualSection block={active} annual={active.annual} dataset={data.annualDataset} naicsVersion={data.naicsVersion} />}
      {data.valueAddedDataset && active.valueAdded && (
        <ValueAddedSection block={active} valueAdded={active.valueAdded} dataset={data.valueAddedDataset} naicsVersion={data.naicsVersion} />
      )}
    </div>
  );
}

/** BEA value added for the selected category, or for the BEA industry that contains it. */
function ValueAddedSection({ block, valueAdded, dataset, naicsVersion }: { block: NaicsBlock; valueAdded: ValueAddedBlock; dataset: DatasetInfo; naicsVersion: number }) {
  const [showTable, setShowTable] = useState(false);
  const { industry, series } = valueAdded;
  const naics = `NAICS ${naicsVersion} ${block.code}`;
  return (
    <section className="space-y-3 border-t border-slate-200 pt-3" data-testid="value-added-section" aria-label="BEA value added">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-800">Value added</div>
          <div className="text-xs text-slate-600">BEA GDP by industry: the industry&apos;s contribution to U.S. gross domestic product, annual</div>
        </div>
        {series && (
          <button onClick={() => setShowTable((v) => !v)} className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {showTable ? "Show chart" : "Show as table"}
          </button>
        )}
      </div>

      {!dataset.lastSuccess ? (
        <EmptyState title="BEA value added has not been loaded">
          No BEA data is on file yet. Run the <code>bea</code> ingestion job (see README) to show it here.
        </EmptyState>
      ) : (
        <>
          {dataset.isStale && (
            <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="value-added-stale-warning">
              <span className="font-semibold">This data may be out of date.</span> It was last refreshed on {dataset.lastSuccess.slice(0, 10)}, more than{" "}
              {dataset.staleAfterDays} days ago.
            </div>
          )}
          {!industry ? (
            <EmptyState title={`No BEA industry matches NAICS ${block.code}`}>
              BEA publishes value added under its own industry codes, and none of them equals or contains this category. Values for industries that only overlap it
              are not shown.
            </EmptyState>
          ) : !series ? (
            <EmptyState title={`No BEA values on file for ${industry.title}`}>
              This category corresponds to BEA industry {industry.code}, but no value added for it is on file. Nothing is estimated in its place.
            </EmptyState>
          ) : (
            <>
              {industry.relation === "equivalent" ? (
                <p className="text-xs text-slate-600" data-testid="value-added-match">
                  BEA industry {industry.code}, {industry.title}, covers the same industries as {naics}.
                </p>
              ) : (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="value-added-broader">
                  <span className="font-semibold">Broader industry.</span> BEA does not publish value added for {naics} on its own. The figures below are for BEA
                  industry {industry.code}, {industry.title}, which contains this category and others. They are not the value added of this category.
                </div>
              )}
              <div className="grid gap-3 md:grid-cols-3">
                {showTable ? <SeriesTable series={series} testPrefix="va-" /> : <SeriesChart series={series} testPrefix="va-" />}
              </div>
            </>
          )}
          <div className="border-t border-slate-100 pt-2 text-xs text-slate-500" data-testid="value-added-source">
            Source: {dataset.attribution},{" "}
            <a className="underline" href={dataset.methodologyUrl ?? dataset.sourceUrl} target="_blank" rel="noreferrer">
              {dataset.name}
            </a>
            . Last refreshed {dataset.lastSuccess.slice(0, 10)}. {dataset.refreshCadence}. Current dollars, not adjusted for inflation, so year-over-year change
            includes price change. BEA counts government-run schools, hospitals, utilities and transit under government, not in the industry shown here.
          </div>
        </>
      )}
    </section>
  );
}

/** Census County Business Patterns for the selected category. */
function AnnualSection({ block, annual, dataset, naicsVersion }: { block: NaicsBlock; annual: AnnualBlock; dataset: DatasetInfo; naicsVersion: number }) {
  const [showTable, setShowTable] = useState(false);
  const older = annual.links.filter((l) => l.version !== naicsVersion);
  const partial = older.filter((l) => l.relation === "partial");
  const equivalent = older.find((l) => l.relation === "equivalent");
  return (
    <section className="space-y-3 border-t border-slate-200 pt-3" data-testid="annual-section" aria-label="County Business Patterns">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-800">Annual business counts</div>
          <div className="text-xs text-slate-600">Census County Business Patterns: establishments, mid-March employment and annual payroll, United States</div>
        </div>
        {annual.series.length > 0 && (
          <button onClick={() => setShowTable((v) => !v)} className="rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {showTable ? "Show charts" : "Show as table"}
          </button>
        )}
      </div>

      {!dataset.lastSuccess ? (
        <EmptyState title="County Business Patterns has not been loaded">
          No Census data is on file yet. Run the <code>cbp</code> ingestion job (see README) to show it here.
        </EmptyState>
      ) : (
        <>
          {dataset.isStale && (
            <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="annual-stale-warning">
              <span className="font-semibold">This data may be out of date.</span> It was last refreshed on {dataset.lastSuccess.slice(0, 10)}, more than{" "}
              {dataset.staleAfterDays} days ago.
            </div>
          )}
          {annual.series.length > 0 ? (
            <>
              {equivalent && (
                <p className="text-xs text-slate-600" data-testid="annual-match">
                  Census codes these years in NAICS {equivalent.version}.{" "}
                  {equivalent.code === block.code
                    ? `NAICS ${equivalent.version} ${equivalent.code} covers the same businesses as NAICS ${naicsVersion} ${block.code}.`
                    : `NAICS ${equivalent.version} ${equivalent.code} (${equivalent.title}) was renumbered to NAICS ${naicsVersion} ${block.code} and covers the same businesses.`}
                </p>
              )}
              <div className="grid gap-3 md:grid-cols-3">
                {annual.series.map((s) =>
                  showTable ? <SeriesTable key={s.measure} series={s} testPrefix="annual-" /> : <SeriesChart key={s.measure} series={s} testPrefix="annual-" />
                )}
              </div>
            </>
          ) : partial.length > 0 ? (
            <EmptyState title={`Not shown for NAICS ${block.code}: the category changed in ${naicsVersion}`}>
              Census codes these years in NAICS {partial[0].version}, where this category did not exist in the same form. The closest older{" "}
              {partial.length === 1 ? "category is" : "categories are"}{" "}
              {partial
                .slice(0, 4)
                .map((l) => `${l.code} ${l.title}`)
                .join("; ")}
              {partial.length > 4 ? `; and ${partial.length - 4} more` : ""}. Each covers a different set of businesses, so their values are not shown as if they were
              this category.
            </EmptyState>
          ) : (
            <EmptyState title={`No published Census values for NAICS ${block.code}`}>
              Census holds no disclosed national values for this category. Nothing is estimated in their place.
            </EmptyState>
          )}
          <div className="border-t border-slate-100 pt-2 text-xs text-slate-500" data-testid="annual-source">
            Source: {dataset.attribution},{" "}
            <a className="underline" href={dataset.methodologyUrl ?? dataset.sourceUrl} target="_blank" rel="noreferrer">
              {dataset.name}
            </a>
            . Last refreshed {dataset.lastSuccess.slice(0, 10)}. Published {dataset.refreshCadence.toLowerCase()}. Employment is for the pay period that includes
            March 12. Census changes employment and payroll values by a small random amount and withholds values that would identify a single business. These
            counts come from a different program than the BLS figures above and will not match them.
          </div>
        </>
      )}
    </section>
  );
}

function NaicsCharts({ block }: { block: NaicsBlock }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          {block.ownership === "Private" ? "Private-sector establishments" : `${block.ownership} establishments (no private-sector data is published)`}, United States, not
          seasonally adjusted.
        </span>
        <button onClick={() => setShowTable((v) => !v)} className="rounded border border-slate-200 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50">
          {showTable ? "Show charts" : "Show as table"}
        </button>
      </div>
      <div className="mt-2 grid gap-3 md:grid-cols-3">
        {block.series.map((s) => (showTable ? <SeriesTable key={s.measure} series={s} /> : <SeriesChart key={s.measure} series={s} />))}
      </div>
    </div>
  );
}

function SeriesHeader({ series, testPrefix = "" }: { series: ObservedSeries; testPrefix?: string }) {
  const last = series.points[series.points.length - 1];
  const yoy = yearOverYear(series.points);
  const revised = series.points.filter((p) => p.revisions > 0).length;
  const noise = noiseText(last.flag);
  return (
    <div>
      <div className="text-sm font-semibold text-slate-800">{MEASURE_LABELS[series.measure]}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900" data-testid={`${testPrefix}latest-${series.measure}`}>
        {formatValue(series.measure, last.value)}
      </div>
      <div className="text-xs text-slate-500">
        {formatPeriod(last.period, series.frequency)} · {displayUnit(series)}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-600">
        {yoy === null ? (
          <span>Year-over-year change not available</span>
        ) : (
          <>
            <span>
              {yoy > 0 ? "+" : ""}
              {yoy.toFixed(1)}% vs. a year earlier
            </span>
            <InfoStateBadge state="derived" />
          </>
        )}
      </div>
      {revised > 0 && <div className="mt-1 text-xs text-slate-500">{revised} value(s) revised by the publisher since first stored.</div>}
      {noise && <div className="mt-1 text-xs text-slate-500">{noise}.</div>}
    </div>
  );
}

function SeriesChart({ series, testPrefix }: { series: ObservedSeries; testPrefix?: string }) {
  const data = series.points.map((p) => ({ ...p, label: formatPeriod(p.period, series.frequency) }));
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
      <SeriesHeader series={series} testPrefix={testPrefix} />
      <div className="mt-2 h-32" role="img" aria-label={`${MEASURE_LABELS[series.measure]} over time`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "#64748b" }} minTickGap={40} />
            <YAxis
              width={isDollarAmount(series.measure) ? 56 : 44}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: "#64748b" }}
              domain={["auto", "auto"]}
              tickFormatter={(v: number) =>
                isDollarAmount(series.measure) ? formatValue(series.measure, v) : Intl.NumberFormat("en-US", { notation: "compact" }).format(v)
              }
            />
            <Tooltip formatter={(v: number) => [formatValue(series.measure, Number(v)), MEASURE_LABELS[series.measure]]} />
            <Line type="linear" dataKey="value" stroke="#1F4B99" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="text-[11px] text-slate-500">Vertical axis does not start at zero.</div>
    </div>
  );
}

function SeriesTable({ series, testPrefix }: { series: ObservedSeries; testPrefix?: string }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
      <SeriesHeader series={series} testPrefix={testPrefix} />
      <div className="mt-2 max-h-40 overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="font-medium">Period</th>
              <th className="text-right font-medium">Value</th>
            </tr>
          </thead>
          <tbody>
            {[...series.points].reverse().map((p) => (
              <tr key={p.period} className="border-t border-slate-100">
                <td>{formatPeriod(p.period, series.frequency)}</td>
                <td className="text-right tabular-nums">{formatValue(series.measure, p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
