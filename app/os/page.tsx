"use client";

import { useEffect, useMemo, useState } from "react";
import {
  compareSet,
  macroLinkages,
  indicatorHub,
  layoutModes,
  opportunities,
  riskGrid,
  shockRadar,
  structuralTrends,
  viewModes,
  IndicatorDatum,
  LayoutMode,
  ViewMode
} from "../../lib/advancedData";
import {
  Area,
  AreaChart,
  CartesianGrid,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { agentPresets, AgentResult, runMultiAgent } from "../../lib/agents";
import { AiStatus, clearLegacyBrowserKey, getAiStatus } from "../../lib/aiClient";
import {
  getIndustriesList,
  getIndustryData,
  getPlayersByIndustry,
  getScenarios,
  getTrends,
  getValueChainMap
} from "../../lib/dataLoader";
import { buildSnapshot, downloadText, exportFilename, snapshotToMarkdown } from "../../lib/exporters";
import { EmptyState, InfoStateBadge } from "../../components/common/InfoState";
import classNames from "classnames";
import CommandPalette from "../../components/CommandPalette";
import MacroStrip from "../../components/world/MacroStrip";
import { Scenario as ScenarioType, Trend, ValueChainMap } from "../../lib/advancedTypes";
import { Fragment } from "react";

const industries = getIndustriesList();
const sample = <InfoStateBadge state="sample" />;

export default function AdvancedOS() {
  const [viewMode, setViewMode] = useState<ViewMode>("Executive");
  const [layout, setLayout] = useState<LayoutMode>("Dashboard");
  const [selectedIndustries, setSelectedIndustries] = useState(() => compareSet.slice(0, 3).map((i) => i.id));
  const [focusIndustryId, setFocusIndustryId] = useState(industries[0].id);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [agentResults, setAgentResults] = useState<AgentResult[]>([]);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [trends] = useState<Trend[]>(() => getTrends());
  const [scenariosData] = useState<ScenarioType[]>(() => getScenarios());
  const [activeTab, setActiveTab] = useState<
    "Dashboard" | "Indicators" | "Macro" | "Risks" | "Trends" | "Opportunities" | "AI Reports"
  >("Dashboard");
  const [indicatorFilter, setIndicatorFilter] = useState<"All" | "Macro" | "Leading" | "Lagging" | "Sentiment" | "Commodity">("All");

  useEffect(() => {
    clearLegacyBrowserKey();
    getAiStatus().then(setAiStatus);
  }, []);

  const focusBundle = useMemo(() => getIndustryData(focusIndustryId) ?? getIndustryData(industries[0].id)!, [focusIndustryId]);
  const valueChainMap = useMemo(() => getValueChainMap(focusIndustryId), [focusIndustryId]);
  const players = useMemo(() => getPlayersByIndustry(focusIndustryId), [focusIndustryId]);

  const selectedIndustryData = useMemo(
    () => compareSet.filter((c) => selectedIndustries.includes(c.id)),
    [selectedIndustries]
  );

  const comparisonRadar = useMemo(
    () =>
      selectedIndustryData.map((item) => ({
        industry: item.name,
        Growth: item.growth,
        Margin: item.margin,
        "CAPEX Intensity": item.capex,
        "Risk Level": item.risk,
        Complexity: item.complexity
      })),
    [selectedIndustryData]
  );

  const runAgents = async () => {
    setAgentLoading(true);
    setAgentError(null);
    try {
      setAgentResults(await runMultiAgent(agentPresets, focusBundle, viewMode));
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setAgentLoading(false);
    }
  };

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  const filteredIndicators = indicatorHub.filter(
    (ind) => indicatorFilter === "All" || ind.category === indicatorFilter
  );

  const exportSnapshot = (format: "json" | "md") => {
    const snapshot = buildSnapshot(
      focusBundle,
      agentResults.length ? { model: aiStatus?.model ?? null, results: agentResults } : null
    );
    if (format === "json") {
      downloadText(exportFilename(focusIndustryId, "json"), JSON.stringify(snapshot, null, 2), "application/json");
    } else {
      downloadText(exportFilename(focusIndustryId, "md"), snapshotToMarkdown(snapshot), "text/markdown");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <CommandPalette
        commands={[
          { id: "run-agents", label: "Run AI agents", action: runAgents },
          { id: "scroll-indicators", label: "Go to Indicators", action: () => scrollTo("indicators") },
          { id: "scroll-risk", label: "Go to Risk grid", action: () => scrollTo("risk-grid") },
          { id: "scroll-compare", label: "Go to Comparison", action: () => scrollTo("comparison") },
          { id: "scroll-scenarios", label: "Go to Scenarios", action: () => scrollTo("scenarios") },
          { id: "scroll-valuechain", label: "Go to Value Chain", action: () => scrollTo("value-chain") },
          { id: "scroll-players", label: "Go to Players", action: () => scrollTo("players") },
          { id: "scroll-exports", label: "Go to Exports", action: () => scrollTo("exports") },
          { id: "scroll-ai-reports", label: "Go to AI Reports", action: () => scrollTo("ai-reports") },
          { id: "export-json", label: "Export JSON snapshot", action: () => exportSnapshot("json") },
          { id: "export-md", label: "Export Markdown report", action: () => exportSnapshot("md") }
        ]}
      />
      <div className="bg-slate-900 text-slate-50">
        <div className="mx-auto max-w-6xl px-4 py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200">Market 360° OS</div>
              <h1 className="text-3xl font-semibold text-white">Advanced AI Intelligence System</h1>
              <p className="text-sm text-slate-300">Layout prototype. Most figures below are illustrative samples.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {viewModes.map((mode) => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={classNames(
                    "rounded-full px-3 py-2 text-xs font-semibold",
                    viewMode === mode ? "bg-emerald-500 text-white" : "bg-white/10 text-emerald-100"
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span>Layout:</span>
            {layoutModes.map((mode) => (
              <button
                key={mode}
                onClick={() => setLayout(mode)}
                className={classNames(
                  "rounded-full px-3 py-1 font-semibold",
                  layout === mode ? "bg-white text-slate-900" : "bg-white/10 text-white"
                )}
              >
                {mode}
              </button>
            ))}
            <span className="ml-4">Tabs:</span>
            {["Dashboard", "Indicators", "Macro", "Risks", "Trends", "Opportunities", "AI Reports"].map((tab) => (
              <button
                key={tab}
                onClick={() => {
                  setActiveTab(tab as typeof activeTab);
                  scrollTo(TAB_TARGETS[tab] ?? "value-chain");
                }}
                className={classNames(
                  "rounded-full px-3 py-1 font-semibold",
                  activeTab === tab ? "bg-white text-slate-900" : "bg-white/10 text-white"
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900" data-testid="sample-banner">
          <span className="font-semibold">Most of this page is illustrative sample data.</span> Sections marked{" "}
          {sample} use made-up values that show the intended layout. They are not measurements, forecasts or AI output.
          The &quot;Global macro&quot; section below is real: it shows published figures from the data backend, each with its source.
        </div>
        <MacroStrip />
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <label className="text-sm font-semibold text-slate-900" htmlFor="focus-industry">
            Focus industry
          </label>
          <select
            id="focus-industry"
            value={focusIndustryId}
            onChange={(e) => {
              setFocusIndustryId(e.target.value);
              // Agent output belongs to the industry it was generated for.
              setAgentResults([]);
              setAgentError(null);
            }}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          >
            {industries.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-600">Used for the value chain, players, AI agents and exports.</span>
        </div>
        <section id="value-chain" className="grid gap-4 lg:grid-cols-[1.2fr,0.8fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Industry Intelligence Hub</div>
                <div className="text-lg font-semibold text-slate-900">Macro → Micro</div>
              </div>
              <div className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">Modes: {viewMode}</div>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <IntelligenceCard title="Demographics & Segmentation" items={["Customer mix", "Region weight", "Buyer roles"]} />
              <IntelligenceCard title="Value Chain" items={["Upstream", "Midstream", "Downstream"]} />
              <IntelligenceCard title="Unit Economics" items={["COGS", "Gross margin", "CAC / LTV"]} />
              <IntelligenceCard title="Market Structure" items={["Fragmentation", "Pricing power", "Switching costs"]} />
              <IntelligenceCard title="Regulatory & ESG" items={["Reg pressure index", "Compliance hotspots"]} />
              <IntelligenceCard title="Talent & Labor" items={["Skill gaps", "Wage pressure", "Attrition risk"]} />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Command & Search</div>
                <div className="text-lg font-semibold text-slate-900">Command palette</div>
              </div>
              <div className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">⌘K</div>
            </div>
            <div className="mt-3 space-y-2">
              <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">
                Press ⌘K or Ctrl+K to run commands such as Run AI agents or Export Markdown report.
              </div>
            </div>
            <div className="mt-3">
              <div className="text-sm font-semibold text-slate-900">Layout presets</div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-slate-700">
                <span className="rounded-full bg-slate-100 px-3 py-1">Dashboard</span>
                <span className="rounded-full bg-slate-100 px-3 py-1">Research</span>
                <span className="rounded-full bg-slate-100 px-3 py-1">Executive</span>
                <span className="rounded-full bg-slate-100 px-3 py-1">Quant</span>
              </div>
            </div>
          </div>
        </section>

        <section id="players" className="grid gap-4 lg:grid-cols-[1.1fr,0.9fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Value Chain Engine</div>
                <div className="text-lg font-semibold text-slate-900">Node map & constraints</div>
              </div>
              {valueChainMap && sample}
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {(valueChainMap?.nodes ?? []).map((node) => (
                <div key={node.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-900">{node.label}</div>
                    <div className="text-xs text-slate-600">{node.stage}</div>
                  </div>
                  <div className="mt-1 text-xs text-slate-700">Margin: {node.margin}</div>
                </div>
              ))}
            </div>
            <div className={classNames("mt-3 rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-800", !valueChainMap && "hidden")}>
              {valueChainMap?.edges.map((edge) => (
                <div key={`${edge.from}-${edge.to}`} className="flex items-center justify-between">
                  <span>
                    {edge.from} → {edge.to}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5">Constraint: {edge.constraint ?? "Flow"}</span>
                </div>
              ))}
            </div>
            {!valueChainMap && (
              <div className="mt-3">
                <EmptyState title="No value-chain map for this industry yet" />
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Competitive Structure</div>
                <div className="text-lg font-semibold text-slate-900">Key players & positioning</div>
              </div>
              {players && sample}
            </div>
            {players && <p className="mt-1 text-xs text-slate-500">Company names are fictional placeholders.</p>}
            <div className="mt-3 space-y-2">
              {(players?.players ?? []).map((p) => (
                <div key={p.name} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-600">{p.category}</div>
                  </div>
                  <div className="text-xs text-slate-700">{p.position}</div>
                  <div className="text-[11px] text-emerald-700">Advantage: {p.advantage}</div>
                </div>
              ))}
              {!players && <EmptyState title="No player profiles for this industry yet" />}
            </div>
          </div>
        </section>

        <section id="indicators" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Indicator Intelligence Center</div>
              <div className="text-lg font-semibold text-slate-900">Macro, Leading, Lagging, Sentiment</div>
            </div>
            {sample}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {["All", "Macro", "Leading", "Lagging", "Sentiment", "Commodity"].map((f) => (
              <button
                key={f}
                onClick={() => setIndicatorFilter(f as typeof indicatorFilter)}
                className={classNames(
                  "rounded-full border px-3 py-1 font-semibold",
                  indicatorFilter === f ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-700"
                )}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {filteredIndicators.map((ind) => (
              <IndicatorCard key={ind.name} datum={ind} />
            ))}
          </div>
        </section>

        <section id="macro" className="grid gap-4 lg:grid-cols-[1.1fr,0.9fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Macro Shock Radar</div>
                <div className="text-lg font-semibold text-slate-900">Vulnerability heatmap</div>
              </div>
              {sample}
            </div>
            <div className="mt-3 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={shockRadar}>
                  <PolarGrid />
                  <PolarAngleAxis dataKey="name" />
                  <PolarRadiusAxis angle={45} domain={[0, 100]} />
                  <Radar dataKey="score" stroke="#0f766e" fill="#0f766e" fillOpacity={0.4} />
                  <Tooltip />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {shockRadar.slice(0, 4).map((item) => (
                <div key={item.name} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-800">
                  <div className="font-semibold">{item.name}</div>
                  <div className="text-xs text-slate-600">{item.explanation}</div>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50 p-3">
              <div className="text-sm font-semibold text-slate-900">Macro heatmap</div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs font-semibold text-slate-700">
                <span>Shock</span>
                <span>Score</span>
                <span>Risk band</span>
              </div>
              <div className="mt-1 grid grid-cols-3 gap-2 text-xs">
                {shockRadar.map((item) => {
                  const band = item.score > 70 ? "High" : item.score > 50 ? "Medium" : "Low";
                  const bandColor =
                    band === "High" ? "bg-rose-100 text-rose-700" : band === "Medium" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700";
                  return (
                    <Fragment key={`heat-${item.name}`}>
                      <span className="rounded bg-white px-2 py-1">{item.name}</span>
                      <span className="rounded bg-white px-2 py-1 text-center">{item.score}</span>
                      <span className={classNames("rounded px-2 py-1 text-center", bandColor)}>{band}</span>
                    </Fragment>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Structural Trends Engine</div>
                  <div className="text-lg font-semibold text-slate-900">Long-term forces</div>
                </div>
              {sample}
            </div>
            <div className="mt-3 space-y-3">
              {structuralTrends.map((trend) => (
                <div key={trend.name} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{trend.name}</div>
                        <div className="text-xs text-slate-600">{trend.description}</div>
                      </div>
                      <div className="text-right text-xs text-slate-600">
                        <div>Likelihood: {trend.likelihood}</div>
                        <div>Impact: {trend.impact}</div>
                        <div>Horizon: {trend.horizon}</div>
                      </div>
                    </div>
                    <div className="mt-2 text-xs text-slate-700">Implication: {trend.implication}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Macro → Industry Linkages</div>
                  <div className="text-lg font-semibold text-slate-900">Sensitivity and direction</div>
                </div>
                {sample}
              </div>
              <div className="mt-3 space-y-2">
                {macroLinkages.map((link) => (
                  <div key={link.name} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between">
                      <div className="font-semibold text-slate-900">{link.name}</div>
                      <div className="text-xs text-slate-600">{link.exposure}</div>
                    </div>
                    <div className="text-xs text-slate-700">{link.why}</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-700">
                      <span className="rounded-full bg-white px-2 py-0.5">Sensitivity: {link.sensitivity}</span>
                      {link.direction && <span className="rounded-full bg-white px-2 py-0.5">Direction: {link.direction}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="trends" className="grid gap-4 lg:grid-cols-[1.1fr,0.9fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Structural Trends Engine</div>
                <div className="text-lg font-semibold text-slate-900">Long-term forces</div>
              </div>
              {sample}
            </div>
            <div className="mt-3 space-y-3">
              {structuralTrends.map((trend) => (
                <div key={trend.name} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{trend.name}</div>
                      <div className="text-xs text-slate-600">{trend.description}</div>
                    </div>
                    <div className="text-right text-xs text-slate-600">
                      <div>Likelihood: {trend.likelihood}</div>
                      <div>Impact: {trend.impact}</div>
                      <div>Horizon: {trend.horizon}</div>
                    </div>
                  </div>
                  <div className="mt-2 text-xs text-slate-700">Implication: {trend.implication}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Opportunity Radar</div>
                <div className="text-lg font-semibold text-slate-900">White space map</div>
              </div>
              {sample}
            </div>
            <div className="mt-3 space-y-2">
              {opportunities.map((opp) => (
                <div key={opp.name} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                    <span>{opp.name}</span>
                    <span className="text-xs text-slate-600">{opp.category}</span>
                  </div>
                  <div className="text-xs text-slate-700">{opp.rationale}</div>
                  <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-slate-600">
                    <span className="rounded-full bg-white px-2 py-0.5">Enablers: {opp.enablers.join(", ")}</span>
                    <span className="rounded-full bg-white px-2 py-0.5">ROI: {opp.roi}</span>
                    <span className="rounded-full bg-white px-2 py-0.5">Difficulty: {opp.difficulty}/5</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="risk-grid" className="grid gap-4 lg:grid-cols-[1.1fr,0.9fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Risk Grid</div>
                <div className="text-lg font-semibold text-slate-900">Mitigations & signals</div>
              </div>
              {sample}
            </div>
            <div className="mt-3 space-y-2">
              {riskGrid.map((risk) => (
                <div key={risk.name} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-900">{risk.name}</div>
                    <div className="text-xs text-slate-600">{risk.type}</div>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-700">
                    <span className="rounded-full bg-white px-2 py-0.5">Prob: {risk.probability}</span>
                    <span className="rounded-full bg-white px-2 py-0.5">Severity: {risk.severity}</span>
                    <span className="rounded-full bg-white px-2 py-0.5">Signals: {risk.signals}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-700">Mitigation: {risk.mitigation}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Scenario Generator</div>
                <div className="text-lg font-semibold text-slate-900">Baseline, stress, disruption</div>
              </div>
              <InfoStateBadge state="hypothetical" />
            </div>
            <div className="mt-3 space-y-3">
              {scenariosData.map((scenario) => (
                <div key={scenario.name} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-slate-900">{scenario.name}</div>
                    <div className="text-xs text-slate-600">{scenario.direction}</div>
                  </div>
                  <div className="text-xs text-slate-700">{scenario.narrative}</div>
                  <div className="mt-2 grid gap-1 text-[11px] text-slate-700 sm:grid-cols-2">
                    <div>Opportunities: {scenario.opportunities.join("; ")}</div>
                    <div>Risks: {scenario.amplifiedRisks.join("; ")}</div>
                    <div>KPIs: {scenario.kpis.join(", ")}</div>
                    <div>Actions: {scenario.recommendations.join(", ")}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="comparison" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Multi-Industry Comparison</div>
              <div className="flex items-center gap-2 text-lg font-semibold text-slate-900">Benchmark engine {sample}</div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {compareSet.map((item) => (
                <button
                  key={item.id}
                  onClick={() =>
                    setSelectedIndustries((prev) =>
                      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                    )
                  }
                  className={classNames(
                    "rounded-full px-3 py-1 font-semibold",
                    selectedIndustries.includes(item.id) ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700"
                  )}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-4 h-80">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={comparisonRadar}>
                <PolarGrid />
                <PolarAngleAxis dataKey="industry" />
                <PolarRadiusAxis angle={45} domain={[0, 100]} />
                <Radar dataKey="Growth" stroke="#22c55e" fill="#22c55e" fillOpacity={0.2} />
                <Radar dataKey="Margin" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.2} />
                <Radar dataKey="CAPEX Intensity" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.2} />
                <Radar dataKey="Risk Level" stroke="#ef4444" fill="#ef4444" fillOpacity={0.15} />
                <Radar dataKey="Complexity" stroke="#a855f7" fill="#a855f7" fillOpacity={0.15} />
                <Tooltip />
              </RadarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-sm font-semibold text-slate-900">Heatmap (risk vs margin)</div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-700">
                <div className="font-semibold">Industry</div>
                <div className="font-semibold">Risk</div>
                <div className="font-semibold">Margin</div>
                {selectedIndustryData.map((item) => (
                  <Fragment key={item.id}>
                    <div className="rounded bg-white px-2 py-1">{item.name}</div>
                    <div
                      className={classNames(
                        "rounded px-2 py-1 text-center",
                        item.risk > 70 ? "bg-rose-100 text-rose-700" : item.risk > 50 ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
                      )}
                    >
                      {item.risk}
                    </div>
                    <div
                      className={classNames(
                        "rounded px-2 py-1 text-center",
                        item.margin > 25 ? "bg-emerald-100 text-emerald-700" : item.margin > 15 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"
                      )}
                    >
                      {item.margin}%
                    </div>
                  </Fragment>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-sm font-semibold text-slate-900">Ranked table</div>
              <div className="mt-2 grid grid-cols-4 gap-2 text-xs font-semibold text-slate-700">
                <span>Industry</span>
                <span>Growth</span>
                <span>CAPEX</span>
                <span>Complexity</span>
              </div>
              <div className="mt-1 space-y-1 text-sm text-slate-800">
                {selectedIndustryData
                  .slice()
                  .sort((a, b) => b.growth - a.growth)
                  .map((item) => (
                    <div key={item.id} className="grid grid-cols-4 gap-2 rounded bg-white px-2 py-1 text-xs">
                      <span className="font-semibold text-slate-900">{item.name}</span>
                      <span>{item.growth}%</span>
                      <span>{item.capex}%</span>
                      <span>{item.complexity}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </section>

        <section id="ai-reports" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">AI Market Copilot</div>
              <div className="text-lg font-semibold text-slate-900">Multi-agent analysis: {focusBundle.industry.name}</div>
              <div className="text-xs text-slate-600" data-testid="ai-status">
                {aiStatus === null && "Checking AI configuration..."}
                {aiStatus?.configured && `Server-side model: ${aiStatus.model}. Agents see only this industry's curated profile.`}
                {aiStatus?.configured && aiStatus.signInRequired && !aiStatus.signedIn && " Sign in on the main page to run agents."}
                {aiStatus && !aiStatus.configured &&
                  "AI is not configured. Set OPENROUTER_API_KEY and OPENROUTER_MODEL on the server (see .env.example)."}
              </div>
            </div>
            <button
              onClick={runAgents}
              disabled={agentLoading || !aiStatus?.configured || (aiStatus.signInRequired === true && !aiStatus.signedIn)}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-emerald-300"
            >
              {agentLoading ? "Running..." : "Run agents"}
            </button>
          </div>
          {agentError && <div className="mt-2 text-sm text-red-600">{agentError}</div>}
          <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {agentResults.length === 0 && (
              <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                Run agents to see outputs. Each agent states what it could not answer from the profile.
              </div>
            )}
            {agentResults.map((result) => (
              <div key={result.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900">{result.title}</div>
                  <InfoStateBadge state="ai" />
                </div>
                <div className="text-xs text-slate-600">{result.focus}</div>
                {result.error && <div className="mt-2 text-xs text-red-600">{result.error}</div>}
                {result.output && (
                  <div className="mt-2 space-y-2 text-sm text-slate-800">
                    <p>{result.output.summary}</p>
                    {result.output.findings.length > 0 && (
                      <ul className="space-y-1 text-xs">
                        {result.output.findings.map((f, idx) => (
                          <li key={idx} className="rounded bg-white px-2 py-1">
                            {f.claim}{" "}
                            <span className="font-semibold text-slate-500">
                              ({f.basis === "inference" ? "inference" : "from profile"})
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {result.output.unknowns.length > 0 && (
                      <div className="text-xs text-slate-600">
                        <div className="font-semibold">Not answerable from the profile</div>
                        <ul className="list-disc pl-4">
                          {result.output.unknowns.map((u, idx) => (
                            <li key={idx}>{u}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {result.raw && <div className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{result.raw}</div>}
              </div>
            ))}
          </div>
        </section>

        <section id="scenarios" className="grid gap-4 lg:grid-cols-[1.1fr,0.9fr]">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" id="exports">
            <div>
              <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Exports</div>
              <div className="text-lg font-semibold text-slate-900">{focusBundle.industry.name}</div>
            </div>
            <p className="mt-2 text-sm text-slate-700">
              Exports contain the curated profile for the focus industry and any agent output from this session. Sample
              data from this page is not included.
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <button
                onClick={() => exportSnapshot("md")}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
              >
                Export Markdown
              </button>
              <button
                onClick={() => exportSnapshot("json")}
                className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50"
              >
                Export JSON snapshot
              </button>
            </div>
            <div className="mt-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              PDF export is planned with the report builder (roadmap Phase 3).
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.18em] text-emerald-600">Trends Engine</div>
                <div className="text-lg font-semibold text-slate-900">Long-horizon forces</div>
              </div>
              {sample}
            </div>
            <div className="mt-3 space-y-2">
              {trends.map((trend) => (
                <div key={trend.name} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-sm">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-slate-900">{trend.name}</div>
                    <div className="text-xs text-slate-600">{trend.horizon} horizon</div>
                  </div>
                  <div className="text-xs text-slate-700">{trend.description}</div>
                  <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-700">
                    <span className="rounded-full bg-white px-2 py-0.5">Likelihood: {trend.likelihood}</span>
                    <span className="rounded-full bg-white px-2 py-0.5">Impact: {trend.impact}</span>
                    <span className="rounded-full bg-white px-2 py-0.5">Implication: {trend.implication}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

const TAB_TARGETS: Record<string, string> = {
  Dashboard: "value-chain",
  Indicators: "indicators",
  Macro: "macro",
  Risks: "risk-grid",
  Trends: "trends",
  Opportunities: "trends",
  "AI Reports": "ai-reports"
};

function IntelligenceCard({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
      <div className="text-sm font-semibold text-slate-900">{title}</div>
      <ul className="mt-1 space-y-1 text-xs text-slate-700">
        {items.map((item) => (
          <li key={item}>• {item}</li>
        ))}
      </ul>
    </div>
  );
}

function IndicatorCard({ datum }: { datum: IndicatorDatum }) {
  const badge =
    datum.direction === "up"
      ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
      : "bg-rose-100 text-rose-700 border border-rose-200";
  const impactBadge =
    datum.direction === "up"
      ? "text-emerald-700 bg-emerald-50 border border-emerald-100"
      : "text-rose-700 bg-rose-50 border border-rose-100";

  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-sm font-semibold text-slate-900">{datum.name}</div>
          <div className="text-xs text-slate-600">{datum.category}</div>
        </div>
        <div className={classNames("rounded-full px-3 py-1 text-xs font-semibold", badge)}>
          {datum.direction === "up" ? "↑" : "↓"} {datum.change}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <span className="font-semibold text-slate-900">{datum.value}</span>
        <span className="text-xs text-slate-600">Sensitivity: {datum.sensitivity}</span>
      </div>
      <div className="mt-2 h-20">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={datum.series}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" hide />
            <YAxis hide />
            <Tooltip />
            <Area type="monotone" dataKey="value" stroke="#0f766e" fill="#a7f3d0" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 text-xs text-slate-700">Why this matters: {datum.why}</div>
      <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-700">
        <span className={classNames("rounded-full px-2 py-0.5 border", impactBadge)}>
          Impact: {datum.direction === "up" ? "Positive" : "Negative"}
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 border border-slate-100">Sensitivity: {datum.sensitivity}</span>
      </div>
    </div>
  );
}
