"use client";

import { useEffect, useState } from "react";
import { AiStatus, getAiStatus, runAiWithSources } from "../../lib/aiClient";
import { Evidence } from "../../lib/evidence";
import { EmptyState, InfoStateBadge } from "../common/InfoState";

const SYSTEM = "You are a macroeconomic and portfolio research assistant. Explain the research outputs supplied; do not produce figures, returns or probabilities of your own. Be brief and plain, state uncertainty, and say when the evidence is insufficient.";

/**
 * A research question answered by a language model that is given only the research engines'
 * outputs (and, with an industry, that industry's regime evidence). The items are listed underneath.
 */
export default function ResearchAsk({ industryId, examples }: { industryId?: string; examples: string[] }) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ content: string; evidence: Evidence[]; unknown: string[] } | null>(null);
  useEffect(() => {
    getAiStatus().then(setStatus);
  }, []);
  const needsSignIn = status?.signInRequired === true && !status.signedIn;
  const ready = status?.configured === true && !needsSignIn;
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await runAiWithSources({ systemPrompt: SYSTEM, userPrompt: `Question: ${question.trim()}`, research: true, ...(industryId ? { industryId } : {}) });
      setAnswer({ content: res.content, evidence: res.evidence, unknown: res.unknownCitations });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The request failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card p-4 print:hidden" data-testid="research-ask">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title">Ask the research assistant</h2>
        <InfoStateBadge state="ai" />
      </div>
      <p className="mt-1 max-w-3xl text-xs text-slate-600">
        The model is given the research engines&apos; outputs only (regime calls with their thresholds, regime statistics{industryId ? " for this industry" : ""}, simulated portfolio results) and told to cite each item and invent nothing. Check the items listed under its answer.
      </p>
      {status && !ready ? (
        <div className="mt-3">
          <EmptyState title={needsSignIn ? "Sign in to ask a question" : "AI is not set up on this server"}>
            {needsSignIn ? "Questions are limited to signed-in users on this deployment." : "Set OPENROUTER_API_KEY and OPENROUTER_MODEL on the server (see README). Everything else on this page works without it."}
          </EmptyState>
        </div>
      ) : (
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim()) void ask(); }}>
          <input aria-label="Your research question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} placeholder={examples[0]} className="min-w-[16rem] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={busy || !ready || !question.trim()} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300">{busy ? "Asking…" : "Ask"}</button>
        </form>
      )}
      <div className="mt-2 flex flex-wrap gap-1">
        {examples.map((q) => (
          <button key={q} type="button" onClick={() => setQuestion(q)} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100">{q}</button>
        ))}
      </div>
      {error && <div className="mt-2 text-xs text-rose-700">{error}</div>}
      {answer && (
        <div className="mt-3">
          <div className="whitespace-pre-wrap rounded-lg border border-violet-200 bg-violet-50/40 p-3 text-sm text-slate-900">{answer.content}</div>
          {answer.unknown.length > 0 && <div className="mt-1 text-xs font-medium text-rose-700">The answer cites {answer.unknown.join(", ")}, which {answer.unknown.length > 1 ? "were" : "was"} not supplied. Treat that part as unsupported.</div>}
          <details className="mt-2 text-xs text-slate-700">
            <summary className="cursor-pointer text-slate-600">{answer.evidence.length} research items given to the model</summary>
            <ul className="mt-1 space-y-0.5">{answer.evidence.map((e) => <li key={e.id}><span className="font-semibold">[{e.id}]</span> ({e.kind}) {e.text} <span className="text-slate-500">Source: {e.source}.</span></li>)}</ul>
          </details>
        </div>
      )}
    </section>
  );
}
