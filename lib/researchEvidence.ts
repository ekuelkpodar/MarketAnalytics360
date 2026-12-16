/**
 * Facts from the research engines handed to the AI model as citable items. The model explains
 * these outputs; it is told not to produce returns, probabilities or history of its own.
 */
import { Evidence } from "./evidence";
import { regimeName } from "./research/regimes";
import type { IndustryRow, PortfolioRun, UsRegimeReport } from "./server/research";

export const RESEARCH_EVIDENCE_RULES = `A "Research data" section follows. Its rules override earlier ones where they differ:
- Items are outputs of this application's research engines (rule-based regime classifications, regime-conditional statistics on industry stock portfolios, factor regressions and simulated portfolio backtests) or dated historical labels. Quote their figures and no other figures. If a figure is not in the items, say that the evidence is not on file.
- After every figure or classification you use, give the item's id in square brackets, for example [S3].
- Simulated backtests are not actual returns; say "simulated" when you use them. Regime calls are rule outputs, not probabilities. Historical associations are not causes and do not predict the future.
- "Insufficient evidence" and "neutral" results must be reported as such, not as zero effects.
- Say which items contradict a conclusion when any do, and what would change the classification (the thresholds given).
- MarketAnalytics360 is not affiliated with Artemis Capital Management; describe the Dragon-inspired portfolio as an independent reconstruction of published research weights.`;

const f = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "n/a" : x.toFixed(d));

export function buildResearchEvidence(input: { us?: UsRegimeReport | null; industry?: IndustryRow | null; portfolios?: PortfolioRun | null }): Evidence[] {
  const out: Omit<Evidence, "id">[] = [];
  const us = input.us;
  if (us?.status === "ok" && us.latest) {
    for (const c of us.latest.calls) {
      const thresholds = c.thresholds ? ` Thresholds: ${c.thresholds}.` : "";
      out.push({ kind: "derived", source: `MarketAnalytics360 ${us.model}, from FRED and Kenneth R. French data`, text: `United States, ${c.dimension.replace("_", "-")} regime for ${c.month}: ${regimeName(c.regime)} (${c.confidence}). ${c.rationale}${thresholds}` });
    }
    if (us.latest.flags.length) out.push({ kind: "derived", source: `MarketAnalytics360 ${us.model}`, text: `Other U.S. rule-based regimes active in ${us.latest.calls[0].month}: ${us.latest.flags.map(regimeName).join(", ")}.` });
    if (us.hmm?.latest != null) out.push({ kind: "estimated", source: `MarketAnalytics360 ${us.hmm.model}`, text: `Statistical cross-check: a two-state hidden Markov model on U.S. market returns gives ${f(us.hmm.latest * 100, 0)}% filtered weight on the turbulent state in ${us.hmm.latestMonth}. It is not a validated forecast; its calls matched the rule-based volatility regime in ${f((us.hmm.agreement ?? NaN) * 100, 0)}% of months.` });
    const sens = us.stability.sensitivity;
    if (sens.length) out.push({ kind: "derived", source: `MarketAnalytics360 ${us.model}`, text: `Sensitivity of the latest U.S. growth-inflation call to the neutral band: ${sens.map((s) => `band ${s.band} → ${regimeName(s.latest)}`).join("; ")}.` });
    if (us.transitions) {
      for (const d of us.transitions.durations) out.push({ kind: "derived", source: `MarketAnalytics360 ${us.model}`, text: `U.S. ${regimeName(d.regime)} spells since 1920: ${d.spells}, median length ${f(d.medianMonths, 0)} months, ${f(d.shareOfMonths * 100, 0)}% of classified months.` });
    }
  }
  const ind = input.industry;
  if (ind) {
    out.push({ kind: "derived", source: "MarketAnalytics360 industry mapping", text: `${ind.name} is mapped to Fama-French portfolio(s) ${ind.portfolios.join(", ") || "none"} with a ${ind.fit} fit (${ind.confidence} confidence): ${ind.rationale}` });
    const tested = ind.cells.filter((c) => c.classification !== "insufficient");
    const ranked = [...tested].sort((a, b) => (b.relativeMean ?? 0) - (a.relativeMean ?? 0));
    for (const c of [...ranked.slice(0, 5), ...ranked.slice(-5)]) {
      out.push({ kind: "derived", source: "Kenneth R. French Data Library; MarketAnalytics360 regime engine", text: `${ind.name} (U.S. stock portfolio proxy) during ${regimeName(c.regime)}: ${f(c.relativeMean)} points a year versus the market (95% interval ${f(c.ciLow)} to ${f(c.ciHigh)}), ${c.months} months, ${c.episodes} episodes, ${c.period}. Classification after false-discovery control: ${c.classification.replace("_", " ")}.` });
    }
    const insufficient = ind.cells.filter((c) => c.classification === "insufficient").length;
    if (insufficient) out.push({ kind: "derived", source: "MarketAnalytics360 regime engine", text: `${ind.name}: ${insufficient} regimes have insufficient evidence (fewer than 24 months or 2 episodes).` });
    if (ind.exposure) {
      out.push({ kind: "estimated", source: "MarketAnalytics360 factor regression (OLS, Newey-West errors)", text: `${ind.name} factor regression ${ind.exposure.period}: ${ind.exposure.coefficients.map((c) => `${c.factor} ${f(c.beta, 2)} (±${f(1.96 * c.se, 2)}${c.discovery ? ", significant after FDR control" : ""})`).join("; ")}. R² ${f(ind.exposure.r2, 2)}; holdout R² from 2000 ${f(ind.exposure.holdoutR2, 2)}.` });
    }
    for (const h of ind.hypotheses.slice(0, 8)) {
      out.push({ kind: "derived", source: "MarketAnalytics360 structural hypotheses (qualitative, not estimated)", text: `Hypothesis, not a measurement: ${ind.name} is expected to ${h.sign === "mixed" ? "have mixed exposure to" : h.sign === 1 ? "benefit from rising" : h.sign === -1 ? "be hurt by rising" : "be little affected by"} ${h.label.toLowerCase()}. ${h.rationale[0]}` });
    }
  }
  const p = input.portfolios;
  if (p?.status === "ok" && p.window) {
    for (const r of p.results.slice(0, 6)) {
      const m = r.metrics;
      out.push({ kind: "estimated", source: "MarketAnalytics360 backtest (simulated)", text: `Simulated ${r.spec.label}, ${m.start} to ${m.end}: ${f(m.cagr)}% a year nominal, ${f(m.realCagr)}% real, volatility ${f(m.volatility)}%, worst drawdown ${f(m.maxDrawdown)}%, average leverage ${f(m.averageLeverage, 2)}. Not actual returns.` });
    }
    for (const s of p.sleeves.filter((s) => ["long_vol", "trend"].includes(s.id))) {
      out.push({ kind: "derived", source: "MarketAnalytics360 sleeve definitions", text: `${s.label} is ${s.provenance}: ${s.method}` });
    }
  }
  return out.slice(0, 60).map((e, i) => ({ id: `S${i + 1}`, ...e }));
}
