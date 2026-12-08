import { useEffect, useState } from "react";
import classNames from "classnames";
import { IndustryDataBundle, Region, Scenario, TimeHorizon } from "../lib/domainTypes";
import { AiStatus, clearLegacyBrowserKey, getAiStatus, runAiWithSources } from "../lib/aiClient";
import { Evidence } from "../lib/evidence";
import { buildIndustryContext, GROUNDING_RULES } from "../lib/prompts";
import { downloadText, exportFilename } from "../lib/exporters";
import { InfoStateBadge } from "./common/InfoState";

interface Props {
  bundle: IndustryDataBundle;
  region: Region;
  timeHorizon: TimeHorizon;
  scenario: Scenario;
  /** Changes when the signed-in account changes. */
  userKey?: string;
}

const defaultPrompt = `Focus on:
- Executive summary
- Opportunities
- Risks
- KPIs to watch over next 12-24 months
- What is not known from this profile`;

export default function AiReportPanel({ bundle, region, timeHorizon, scenario, userKey }: Props) {
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sources, setSources] = useState<{ evidence: Evidence[]; unknown: string[] }>({ evidence: [], unknown: [] });

  useEffect(() => {
    clearLegacyBrowserKey();
  }, []);

  // Re-check when the account changes: AI may need a signed-in user.
  useEffect(() => {
    getAiStatus().then(setAiStatus);
  }, [userKey]);

  // A report belongs to the industry it was generated for: the parent remounts this panel
  // (key = industry id) when the industry changes, which clears it.

  const context = buildIndustryContext(bundle, { region, timeHorizon, scenario, question });

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const answer = await runAiWithSources({
        systemPrompt: `You are a senior market analyst. Produce concise, decision-useful insights.\n\n${GROUNDING_RULES}`,
        userPrompt: `${prompt}\n\nIndustry context:\n${context}`,
        industryId: bundle.industry.id
      });
      setResult(answer.content);
      setSources({ evidence: answer.evidence, unknown: answer.unknownCitations });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const downloadReport = () => {
    const header = `# ${bundle.industry.name}: AI report\n\n_Region: ${region} · Horizon: ${timeHorizon} · Scenario: ${scenario} · Model: ${
      aiStatus?.model ?? "unknown"
    } · ${new Date().toISOString()}_\n\n> AI-generated from a curated, uncited profile${sources.evidence.length ? " and the official data listed below" : ""}. Not verified against sources.\n\n`;
    const footer = sources.evidence.length
      ? `\n\n## Official data given to the model\n\n${sources.evidence.map((e) => `- [${e.id}] (${e.kind}) ${e.text} Source: ${e.source}.`).join("\n")}\n`
      : "";
    downloadText(exportFilename(`${bundle.industry.id}-ai-report`, "md"), header + result + footer + "\n", "text/markdown");
  };

  const needsSignIn = aiStatus?.signInRequired === true && !aiStatus.signedIn;
  const ready = aiStatus?.configured === true && !needsSignIn;

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm uppercase tracking-wide text-slate-500">AI Report</div>
          <div className="text-sm text-slate-600">
            Region: {region} • Horizon: {timeHorizon} • Scenario: {scenario}
          </div>
        </div>
        <button
          onClick={runAnalysis}
          className={classNames(
            "rounded-lg px-4 py-2 text-sm font-semibold text-white",
            loading || !ready ? "bg-primary/60" : "bg-primary hover:bg-primary/90"
          )}
          disabled={loading || !ready}
        >
          {loading ? "Working..." : "Generate AI Report"}
        </button>
      </div>

      <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600" data-testid="ai-status">
        {aiStatus === null && "Checking AI configuration..."}
        {aiStatus && ready && (
          <>
            AI is configured on the server. Model: <span className="font-semibold">{aiStatus.model}</span>
          </>
        )}
        {aiStatus && needsSignIn && "Sign in to generate AI reports."}
        {aiStatus && !ready && !needsSignIn && (
          <>
            AI is not configured. Set <code>OPENROUTER_API_KEY</code> and <code>OPENROUTER_MODEL</code> on the server (see{" "}
            <code>.env.example</code>). The key is never entered or stored in the browser.
          </>
        )}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block text-xs font-medium text-slate-600">
            Prompt template
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="mt-1 h-28 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-primary focus:outline-none"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Question (optional)
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              placeholder="Ask a question about this industry"
            />
          </label>
        </div>
        <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600">
          <div className="font-semibold text-slate-800">Context sent to the model</div>
          <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px]">{context}</pre>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-slate-100 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="text-sm font-semibold text-slate-800">AI Response</div>
            {result && <InfoStateBadge state="ai" />}
          </div>
          <div className="flex items-center gap-2">
            {error && <span className="text-xs text-red-600">{error}</span>}
            {result && (
              <button
                onClick={downloadReport}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Download .md
              </button>
            )}
          </div>
        </div>
        <div className="mt-2 min-h-[120px] whitespace-pre-wrap text-sm text-slate-800">
          {result || "Run an analysis to see the model output. The model sees the profile shown above, plus any official data on file for this industry and the wider economy, which the server adds and lists here afterwards."}
        </div>
        {result && sources.unknown.length > 0 && (
          <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900" data-testid="ai-unknown-citations">
            The answer cites {sources.unknown.join(", ")}, which {sources.unknown.length === 1 ? "is" : "are"} not in the data it was given. Treat the figures next to {sources.unknown.length === 1 ? "it" : "them"} as unsupported.
          </div>
        )}
        {result && (
          <div className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600" data-testid="ai-sources">
            <div className="font-semibold text-slate-800">Official data given to the model</div>
            {sources.evidence.length === 0 ? (
              <p className="mt-1">None. No official data is on file for this industry, so the answer rests on the profile alone and any figure in it is unsupported.</p>
            ) : (
              <ol className="mt-1 max-h-56 space-y-1 overflow-y-auto">
                {sources.evidence.map((e) => (
                  <li key={e.id}>
                    <span className="font-semibold text-slate-800">[{e.id}]</span> <span className="rounded-full border border-slate-200 px-1.5 text-[10px]">{e.kind}</span> {e.text}{" "}
                    <span className="text-slate-400">Source: {e.source}.</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
