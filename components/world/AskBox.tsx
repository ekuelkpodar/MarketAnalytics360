"use client";

import { useEffect, useState } from "react";
import { AiStatus, getAiStatus, runAiWithSources } from "../../lib/aiClient";
import { Evidence } from "../../lib/evidence";
import { EmptyState, InfoStateBadge } from "../common/InfoState";

const SYSTEM = "You are an economist answering a question about the countries named in the data section. Be brief and plain. If the data does not answer the question, say so.";

/**
 * A question about the selected countries, answered by a language model that is given only the
 * figures this application holds for them. The figures are listed under the answer.
 */
export default function AskBox({ countries, names }: { countries: string[]; names: { iso3: string; name: string }[] }) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ content: string; evidence: Evidence[]; unknown: string[] } | null>(null);
  useEffect(() => {
    getAiStatus().then(setStatus);
  }, []);
  const label = countries.map((c) => names.find((n) => n.iso3 === c)?.name ?? c).join(", ");
  const needsSignIn = status?.signInRequired === true && !status.signedIn;
  const ready = status?.configured === true && !needsSignIn;

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await runAiWithSources({ systemPrompt: SYSTEM, userPrompt: `Question: ${question.trim()}`, countries });
      setAnswer({ content: res.content, evidence: res.evidence, unknown: res.unknownCitations });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The request failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card p-4 print:hidden" data-testid="ask-box">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="section-title">Ask about these countries</h2>
        <InfoStateBadge state="ai" />
      </div>
      <p className="mt-1 max-w-3xl text-xs text-slate-600">
        The model is given the figures on file for {label || "the countries you select"} and told to use no others and to cite each one. Its answer is
        not checked; the figures it was given are listed underneath so you can check them.
      </p>
      {status && !ready ? (
        <div className="mt-3">
          <EmptyState title={needsSignIn ? "Sign in to ask a question" : "AI is not set up on this server"}>
            {needsSignIn ? "Questions are limited to signed-in users on this deployment." : "Set OPENROUTER_API_KEY and OPENROUTER_MODEL on the server (see README). Everything else on this page works without it."}
          </EmptyState>
        </div>
      ) : (
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim() && countries.length) void ask(); }}>
          <input
            aria-label="Your question" data-testid="ask-input" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500}
            placeholder="For example: which of these has the tightest monetary policy, and why might that matter?"
            className="min-w-[16rem] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" disabled={busy || !ready || !question.trim() || countries.length === 0} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:bg-slate-300">
            {busy ? "Asking…" : "Ask"}
          </button>
        </form>
      )}
      {countries.length === 0 && <div className="mt-2 text-xs text-slate-500">Select a country or add some to the comparison first.</div>}
      {error && <div className="mt-2 text-xs text-rose-700">{error}</div>}
      {answer && (
        <div className="mt-3" data-testid="ask-answer">
          <div className="whitespace-pre-wrap rounded-lg border border-violet-200 bg-violet-50/40 p-3 text-sm text-slate-900">{answer.content}</div>
          {answer.unknown.length > 0 && (
            <div className="mt-1 text-xs font-medium text-rose-700">The answer cites {answer.unknown.join(", ")}, which {answer.unknown.length > 1 ? "were" : "was"} not supplied. Treat that part as unsupported.</div>
          )}
          <details className="mt-2 text-xs text-slate-700">
            <summary className="cursor-pointer text-slate-600">{answer.evidence.length} figures given to the model</summary>
            <ul className="mt-1 space-y-0.5">
              {answer.evidence.map((e) => <li key={e.id}><span className="font-semibold">[{e.id}]</span> ({e.kind}) {e.text} <span className="text-slate-500">Source: {e.source}.</span></li>)}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}
