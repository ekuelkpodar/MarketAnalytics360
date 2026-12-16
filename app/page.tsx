"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import IndustrySidebar from "../components/IndustrySidebar";
import FilterBar from "../components/FilterBar";
import OverviewPanel from "../components/OverviewPanel";
import DemographicsPanel from "../components/DemographicsPanel";
import BusinessValueChainPanel from "../components/BusinessValueChainPanel";
import MacroEnvironmentPanel from "../components/MacroEnvironmentPanel";
import LeadingIndicatorsPanel from "../components/LeadingIndicatorsPanel";
import LaggingIndicatorsPanel from "../components/LaggingIndicatorsPanel";
import AiReportPanel from "../components/AiReportPanel";
import ObservedDataPanel from "../components/ObservedDataPanel";
import InternationalPanel from "../components/InternationalPanel";
import LinkagesPanel from "../components/LinkagesPanel";
import IndustryRegimePanel from "../components/research/IndustryRegimePanel";
import { getIndustriesList, getIndustryData, missingSections } from "../lib/dataLoader";
import { Region, Scenario, TimeHorizon } from "../lib/domainTypes";
import AuthModal from "../components/AuthModal";
import { useSession } from "../lib/useSession";
import { EmptyState, InfoStateBadge } from "../components/common/InfoState";
import { ALL_PAGES } from "../components/shell/nav";

const industries = getIndustriesList();
const NO_DATA = "No data yet";

const START_HERE = [
  { href: "/overview", question: "How is the world economy doing?", answer: "Growth, inflation, rates and how widespread each trend is, on one page." },
  { href: "/regimes", question: "What regime are we in?", answer: "Growth-inflation, policy, credit and volatility calls, each with its inputs and thresholds." },
  { href: "/industries/regimes", question: "Which industries hold up when?", answer: "A century of industry returns in each regime, tested so noise is not shown as signal." },
  { href: "/dragon", question: "Would a multi-regime portfolio have held up?", answer: "Backtest Dragon-inspired and classic allocations, or your own, over the same months." },
  { href: "/world", question: "How does one country compare?", answer: "Every indicator on a map, side by side, or over time for up to five economies." },
  { href: "/links", question: "Who depends on whom?", answer: "Trade and bank-lending links, and which economies rely on a few buyers." }
];
const detailedCount = industries.filter((i) => {
  const b = getIndustryData(i.id);
  return b !== undefined && missingSections(b).length === 0;
}).length;

export default function Page() {
  const [selectedIndustryId, setSelectedIndustryId] = useState(industries[0]?.id ?? "automotive");
  const [region, setRegion] = useState<Region>("Global");
  const [timeHorizon, setTimeHorizon] = useState<TimeHorizon>("Short-term");
  const [scenario, setScenario] = useState<Scenario>("Baseline");
  const [filterText, setFilterText] = useState("");
  const { mode: authMode, user, startDemo, signOut } = useSession();
  const demo = authMode === "demo";
  const signInLabel = demo ? "Start demo session" : "Sign in";
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    // Other pages link here with ?industry=<id> to open a specific profile.
    const wanted = new URLSearchParams(window.location.search).get("industry");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wanted && getIndustryData(wanted)) setSelectedIndustryId(wanted);
  }, []);

  const bundle = useMemo(
    () => getIndustryData(selectedIndustryId) ?? getIndustryData(industries[0].id)!,
    [selectedIndustryId]
  );
  const missing = useMemo(() => missingSections(bundle), [bundle]);

  const topSegment = useMemo(() => {
    if (!bundle.demographics) return NO_DATA;
    const seg = [...bundle.demographics.customerSegments].sort((a, b) => b.share - a.share)[0];
    return seg ? `${seg.name} (${seg.type})` : NO_DATA;
  }, [bundle.demographics]);

  const topRegion = useMemo(() => {
    if (!bundle.demographics) return NO_DATA;
    const priority = { High: 3, Medium: 2, Low: 1 } as const;
    const regionEntry = [...bundle.demographics.regions].sort(
      (a, b) => (priority[b.importance as keyof typeof priority] ?? 0) - (priority[a.importance as keyof typeof priority] ?? 0)
    )[0];
    return regionEntry ? `${regionEntry.name} • ${regionEntry.importance}` : NO_DATA;
  }, [bundle.demographics]);

  const riskSpotlight = useMemo(() => {
    if (!bundle.riskProfile) return NO_DATA;
    const impactRank = { High: 3, Medium: 2, Low: 1 } as const;
    const risk = [...bundle.riskProfile.risks].sort(
      (a, b) => (impactRank[b.impact as keyof typeof impactRank] ?? 0) - (impactRank[a.impact as keyof typeof impactRank] ?? 0)
    )[0];
    return risk ? `${risk.item} (${risk.impact})` : NO_DATA;
  }, [bundle.riskProfile]);

  const marginScore = useMemo(() => {
    const map = { Low: 1, Medium: 2, High: 3 };
    const values = bundle.industry.valueChain.map((v) => map[v.marginProfile]);
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    if (avg >= 2.5) return "Margin mix: higher";
    if (avg >= 1.7) return "Margin mix: balanced";
    return "Margin mix: tighter";
  }, [bundle.industry.valueChain]);

  const indicatorCoverage = useMemo(
    () =>
      bundle.indicators
        ? `${bundle.indicators.leadingIndicators.length} leading • ${bundle.indicators.laggingIndicators.length} lagging`
        : NO_DATA,
    [bundle.indicators]
  );

  return (
    <div className="min-h-screen">
      <div className="relative overflow-hidden bg-slate-950 text-slate-50">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-32 -top-24 h-80 w-80 rounded-full bg-emerald-500/20 blur-3xl" />
          <div className="absolute right-[-120px] top-10 h-96 w-96 rounded-full bg-cyan-500/15 blur-3xl" />
          <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
        </div>
        <div className="relative mx-auto max-w-6xl px-6 pb-14 pt-10 lg:pt-14">
          <div className="flex items-center justify-end gap-2">
            {user ? (
              <>
                <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-emerald-100">
                  {user.name}
                  {user.email ? ` · ${user.email}` : ""}
                  {demo ? " · demo" : ""}
                </span>
                <button onClick={signOut} className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-white/30 hover:bg-white/5">
                  Sign out
                </button>
              </>
            ) : (
              <button
                onClick={() => setAuthOpen(true)}
                className="rounded-full border border-emerald-300/50 bg-emerald-400/10 px-4 py-1.5 text-sm font-semibold text-emerald-100 transition hover:border-emerald-200 hover:bg-emerald-400/20"
              >
                {signInLabel}
              </button>
            )}
          </div>

          <div className="mt-8 grid gap-10 lg:grid-cols-[1.25fr,1fr] lg:items-center">
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-100">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                Open data · every figure labeled by where it comes from
              </div>
              <h1 className="font-display text-4xl font-semibold leading-[1.08] tracking-tight text-white sm:text-5xl">
                The world economy, industries and market regimes, in one place.
              </h1>
              <p className="max-w-2xl text-lg leading-relaxed text-slate-300">
                See where the world economy stands, how countries are connected, which regime the economy is in, how industries
                have done in each regime, and how multi-regime portfolios would have held up. Where data is missing, the app says so.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/overview" className="rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-lg shadow-emerald-500/20 transition hover:-translate-y-0.5 hover:shadow-xl">
                  Open the global dashboard
                </Link>
                <button
                  onClick={() => document.getElementById("live-console")?.scrollIntoView({ behavior: "smooth" })}
                  className="rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-100 transition hover:border-white/30 hover:bg-white/5"
                >
                  Explore an industry
                </button>
                <span className="hidden text-xs text-slate-400 sm:inline">
                  or press <kbd className="rounded border border-white/20 px-1.5 py-0.5 text-[10px]">⌘K</kbd> to jump to any page
                </span>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3" data-testid="home-stats">
              {[
                { value: String(industries.length), label: "industry profiles", detail: `${detailedCount} with full detail` },
                { value: "~215", label: "economies", detail: "World Bank, IMF, BIS, OECD" },
                { value: "33", label: "defined regimes", detail: "growth, inflation, policy, credit" },
                { value: "1926", label: "market history from", detail: "monthly U.S. returns" }
              ].map((s) => (
                <div key={s.label} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
                  <dt className="sr-only">{s.label}</dt>
                  <dd>
                    <div className="font-display text-3xl font-semibold text-white">{s.value}</div>
                    <div className="mt-0.5 text-sm font-medium text-slate-200">{s.label}</div>
                    <div className="text-xs text-slate-400">{s.detail}</div>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-6 py-12" aria-labelledby="start-here" data-testid="start-here">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="page-eyebrow">Start here</p>
            <h2 id="start-here" className="mt-1 text-2xl font-semibold text-slate-950">What do you want to know?</h2>
          </div>
          <p className="max-w-md text-sm text-slate-600">Each page answers one question. Everything is also in the menu on the left.</p>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {START_HERE.map((q) => {
            const page = ALL_PAGES.find((p) => p.href === q.href)!;
            const Icon = page.icon;
            return (
              <Link
                key={q.href}
                href={q.href as never}
                className="group card flex flex-col gap-3 p-5 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lg"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-emerald-300 transition group-hover:bg-emerald-600 group-hover:text-white">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold text-slate-900">{q.question}</span>
                  <span className="mt-1 block text-sm text-slate-600">{q.answer}</span>
                </span>
                <span className="mt-auto text-sm font-semibold text-emerald-700">
                  {page.label} <span aria-hidden className="inline-block transition group-hover:translate-x-0.5">→</span>
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section id="live-console" className="border-t border-slate-200/80 bg-white/60 py-14">
        <div className="mx-auto max-w-6xl px-4">
          <div className="flex flex-col gap-3">
            <p className="page-eyebrow">Industry console</p>
            <h2 className="text-2xl font-semibold text-slate-950 sm:text-3xl">Pick an industry and see everything on file for it.</h2>
            <p className="max-w-3xl text-slate-600">
              Profile, value chain and indicators; official U.S. employment and wage data; suppliers and customers; the same
              industry abroad; how it has done in each economic regime; and an AI report built only from those figures.
            </p>
            <p className="text-sm text-slate-600">
              For the world economy on one page, open the{" "}
              <Link href="/overview" className="font-semibold text-emerald-700 underline underline-offset-2" data-testid="overview-link">global dashboard</Link>. For countries, rates, currencies and commodity prices, open the{" "}
              <Link href="/world" className="font-semibold text-emerald-700 underline underline-offset-2" data-testid="world-link">world view</Link>.
            </p>
          </div>
          <div className="mt-6 rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-900/5">
            <div className="relative flex min-h-[780px] overflow-hidden rounded-3xl border border-slate-100">
              {!user && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-white/70 p-6 text-center backdrop-blur-sm">
                  <div className="text-2xl font-semibold text-slate-900">
                    {demo ? "Start a demo session to open the console" : "Sign in to open the console"}
                  </div>
                  <div className="max-w-xl text-slate-600">
                    {demo
                      ? "Explore the industry dashboard and generate AI reports. This is a demo session, not a real account: nothing is verified and no password is needed."
                      : "Sign in or create an account to explore the industry dashboard and generate AI reports."}
                  </div>
                  <button
                    onClick={() => setAuthOpen(true)}
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-700"
                  >
                    {signInLabel}
                  </button>
                </div>
              )}
              <IndustrySidebar
                industries={industries}
                selectedId={selectedIndustryId}
                onSelect={setSelectedIndustryId}
                filterText={filterText}
                onFilterChange={setFilterText}
              />
              <div className="flex-1">
                <FilterBar
                  region={region}
                  timeHorizon={timeHorizon}
                  scenario={scenario}
                  onRegionChange={setRegion}
                  onTimeChange={setTimeHorizon}
                  onScenarioChange={setScenario}
                />
                <main className="space-y-4 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-gradient-to-r from-emerald-500/10 via-cyan-500/5 to-white px-4 py-3">
                    <div>
                      <div className="text-xs uppercase tracking-[0.18em] text-emerald-700">At a glance</div>
                      <div className="text-lg font-semibold text-slate-900">{bundle.industry.name}</div>
                      <div className="text-sm text-slate-600">
                        {region} • {timeHorizon} • {scenario}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600" data-testid="coverage-note">
                        <InfoStateBadge state="curated" />
                        {missing.length === 0
                          ? "All profile sections are on file."
                          : `${4 - missing.length} of 4 detail sections on file. Missing sections are shown as empty.`}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-800">
                      <span className="rounded-full bg-slate-100 px-3 py-1">Top segment: {topSegment}</span>
                      <span className="rounded-full bg-slate-100 px-3 py-1">Focus region: {topRegion}</span>
                      <span className="rounded-full bg-slate-100 px-3 py-1">Risk: {riskSpotlight}</span>
                      <span className="rounded-full bg-slate-100 px-3 py-1">{indicatorCoverage}</span>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                      <div className="text-xs uppercase tracking-wide text-emerald-700">Customer mix</div>
                      <div className="mt-1 text-xl font-semibold text-slate-900">{topSegment}</div>
                      <div className="text-sm text-slate-600">Dominant buyer cohort</div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                      <div className="text-xs uppercase tracking-wide text-emerald-700">Geography</div>
                      <div className="mt-1 text-xl font-semibold text-slate-900">{topRegion}</div>
                      <div className="text-sm text-slate-600">Where demand is weighted</div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                      <div className="text-xs uppercase tracking-wide text-emerald-700">Margin mix</div>
                      <div className="mt-1 text-xl font-semibold text-slate-900">{marginScore}</div>
                      <div className="text-sm text-slate-600">{bundle.industry.valueChain.length} value chain stages</div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                      <div className="text-xs uppercase tracking-wide text-emerald-700">Indicator coverage</div>
                      <div className="mt-1 text-xl font-semibold text-slate-900">{indicatorCoverage}</div>
                      <div className="text-sm text-slate-600">Balanced leading/lagging signals</div>
                    </div>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <OverviewPanel industry={bundle.industry} />
                    <DemographicsPanel demographics={bundle.demographics} />
                  </div>
                  <div className="grid gap-4 lg:grid-cols-[1.2fr,0.8fr]">
                    <BusinessValueChainPanel industry={bundle.industry} />
                    <div className="space-y-4">
                      <MacroEnvironmentPanel macro={bundle.macro} />
                      <div className="card p-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-sm uppercase tracking-wide text-slate-500">Risk & Opportunities</div>
                            <div className="text-sm text-slate-700">Condensed view for prioritization</div>
                          </div>
                          {bundle.riskProfile && (
                            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
                              {bundle.riskProfile.opportunities.length} opportunities
                            </span>
                          )}
                        </div>
                        {!bundle.riskProfile && (
                          <div className="mt-3">
                            <EmptyState title="No risk profile yet" />
                          </div>
                        )}
                        {bundle.riskProfile && (
                          <>
                            <div className="mt-3 space-y-2">
                              {bundle.riskProfile.risks.slice(0, 3).map((risk) => (
                                <div
                                  key={risk.item}
                                  className="flex items-start justify-between rounded-lg border border-amber-100 bg-amber-50 px-3 py-2"
                                >
                                  <div>
                                    <div className="text-sm font-semibold text-amber-800">{risk.item}</div>
                                    <div className="text-xs text-amber-700">Impact: {risk.impact}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                            <div className="mt-3 grid gap-2">
                              {bundle.riskProfile.opportunities.slice(0, 3).map((opp) => (
                                <div key={opp} className="rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                                  {opp}
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <ObservedDataPanel key={`observed-${bundle.industry.id}`} industryId={bundle.industry.id} />
                  <LinkagesPanel key={`linkages-${bundle.industry.id}`} industryId={bundle.industry.id} />
                  <InternationalPanel key={`international-${bundle.industry.id}`} industryId={bundle.industry.id} />
                  <IndustryRegimePanel key={`regimes-${bundle.industry.id}`} industryId={bundle.industry.id} />
                  <LeadingIndicatorsPanel indicators={bundle.indicators} />
                  <LaggingIndicatorsPanel indicators={bundle.indicators} />
                  <AiReportPanel key={`report-${bundle.industry.id}`} bundle={bundle} region={region} timeHorizon={timeHorizon} scenario={scenario} userKey={user?.email ?? ""} />
                </main>
              </div>
            </div>
          </div>
        </div>
      </section>

      <AuthModal open={authOpen} mode={authMode} onClose={() => setAuthOpen(false)} onDemoStart={startDemo} />
    </div>
  );
}
