import { useState } from 'react';
import { Copy, KeyRound, Loader2, SearchCheck, Send, Sparkles, Zap } from 'lucide-react';
import type { AdvisorDraft, CommandGatewaySettings, Project } from '../types';
import { ISSUE_TYPES, STACKS } from '../data/seed';
import { analyzeBug } from '../utils/bssLogic';
import { copyToClipboard, fmtTime } from '../utils/formatters';
import { deriveAiDiagnoseUrl, resolveCommandTargetUrl } from '../utils/orchestrator';

interface AdvisorViewProps {
  project: Project | null;
  draft: AdvisorDraft;
  commandGateway: CommandGatewaySettings;
  activeAccountLabel?: string;
  onUpdateDraft: (patch: Partial<AdvisorDraft>) => void;
  onRunLiveDiagnose: (draft: AdvisorDraft) => Promise<void>;
  onCallProxy: (url: string, payload: string) => Promise<void>;
  onOpenCommandGateway: () => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function AdvisorView({
  project,
  draft,
  commandGateway,
  activeAccountLabel,
  onUpdateDraft,
  onRunLiveDiagnose,
  onCallProxy,
  onOpenCommandGateway,
  onToast,
}: AdvisorViewProps) {
  const [diagnosing, setDiagnosing] = useState(false);
  const analysis = draft.lastAnalysis;
  const derivedAiUrl = deriveAiDiagnoseUrl(resolveCommandTargetUrl(commandGateway));

  const handleAnalyze = () => {
    const result = { ...analyzeBug(draft, project), source: 'local' as const };
    onUpdateDraft({ lastAnalysis: result });
    onToast('Analysis and fix prompt generated', 'success');
  };

  const handleLiveDiagnose = async () => {
    if (!draft.errorLog.trim() && !draft.codeSnippet.trim()) {
      onToast('Paste an error log or snippet first', 'warning');
      return;
    }
    setDiagnosing(true);
    try {
      await onRunLiveDiagnose(draft);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!analysis) return;
    const text = draft.promptTarget === 'aistudio' ? analysis.aiStudioPrompt : analysis.githubIssue;
    const ok = await copyToClipboard(text);
    onToast(ok ? 'Fix prompt copied' : 'Copy failed', ok ? 'success' : 'error');
  };

  const handleProxy = async () => {
    const url = (draft.proxyUrl.trim() || derivedAiUrl);
    if (!/^https:\/\//i.test(url)) {
      onToast('Enter a valid https:// proxy endpoint', 'warning');
      return;
    }
    const payload = JSON.stringify(
      {
        issueType: draft.issueType,
        stack: draft.stack,
        errorLog: draft.errorLog,
        codeSnippet: draft.codeSnippet,
      },
      null,
      2,
    );
    await onCallProxy(url, payload);
  };

  const severityColor =
    analysis?.severity === 'critical'
      ? 'var(--danger)'
      : analysis?.severity === 'warning'
        ? 'var(--warning)'
        : analysis?.severity === 'info'
          ? 'var(--info)'
          : 'var(--accent-text)';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Code &amp; bug fix advisor
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Root-cause analyzer wired to <code className="font-mono-tabular text-[13px] text-[var(--text-primary)]">/ai/diagnose</code> with instant offline fallback.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCommandGateway}
          className="btn-secondary rounded-lg px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
        >
          <KeyRound className="w-3.5 h-3.5" />
          {activeAccountLabel ? `CF: ${activeAccountLabel} · ` : 'Gateway: '}
          {commandGateway.simulateMode ? 'Simulate' : 'Live'}
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <section className="xl:col-span-6 surface-card rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="adv-issue" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Issue type
              </label>
              <select
                id="adv-issue"
                value={draft.issueType}
                onChange={e => onUpdateDraft({ issueType: e.target.value })}
                className="input-base rounded-lg px-3 py-2 text-sm w-full"
              >
                {ISSUE_TYPES.map(t => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="adv-stack" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Stack
              </label>
              <select
                id="adv-stack"
                value={draft.stack}
                onChange={e => onUpdateDraft({ stack: e.target.value })}
                className="input-base rounded-lg px-3 py-2 text-sm w-full"
              >
                {STACKS.map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="adv-err" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Error log or stack trace
            </label>
            <textarea
              id="adv-err"
              rows={5}
              value={draft.errorLog}
              onChange={e => onUpdateDraft({ errorLog: e.target.value })}
              placeholder="Paste console error, HTTP 401/500/CORS diagnostic, or stack trace..."
              className="input-base rounded-lg px-3 py-2.5 text-xs font-mono-tabular w-full"
            />
          </div>

          <div>
            <label htmlFor="adv-code" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Code snippet (optional)
            </label>
            <textarea
              id="adv-code"
              rows={5}
              value={draft.codeSnippet}
              onChange={e => onUpdateDraft({ codeSnippet: e.target.value })}
              placeholder="Paste the failing function, component, or worker route..."
              className="input-base rounded-lg px-3 py-2.5 text-xs font-mono-tabular w-full"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={diagnosing}
              onClick={handleLiveDiagnose}
              className="btn-primary rounded-lg px-4 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {diagnosing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              Run Live AI Diagnose
            </button>
            <button
              type="button"
              onClick={handleAnalyze}
              className="btn-secondary rounded-lg px-3.5 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              Local analyzer
            </button>
            <button
              type="button"
              onClick={() => onUpdateDraft({ errorLog: '', codeSnippet: '', lastAnalysis: null })}
              className="btn-ghost rounded-lg px-3 py-2.5 text-sm whitespace-nowrap"
            >
              Clear
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            {commandGateway.simulateMode
              ? 'Simulate Mode active — Run Live AI Diagnose returns a safe dry-run diagnosis without sending external requests.'
              : `Calls POST ${derivedAiUrl} with Bearer token and falls back to the built-in analyzer if unavailable.`}
          </p>

          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text-secondary)]">
                Optional external proxy diagnosis endpoint
              </span>
              <span className="text-[var(--text-muted)]">Server proxy</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                aria-label="External diagnosis proxy URL"
                value={draft.proxyUrl}
                onChange={e => onUpdateDraft({ proxyUrl: e.target.value })}
                placeholder={derivedAiUrl}
                className="input-base rounded-lg px-3 py-2 text-xs font-mono-tabular flex-1"
              />
              <button
                type="button"
                onClick={handleProxy}
                className="btn-secondary rounded-lg px-3 py-2 text-xs font-medium shrink-0 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Call proxy
              </button>
            </div>
          </div>
        </section>

        <section className="xl:col-span-6 surface-card rounded-xl p-5 flex flex-col gap-4">
          {analysis ? (
            <>
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <SearchCheck className="w-4 h-4 text-[var(--accent)]" />
                    Root-cause analysis
                  </h2>
                  <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
                    {analysis.severity && (
                      <span className="font-semibold uppercase" style={{ color: severityColor }}>
                        {analysis.severity}
                      </span>
                    )}
                    <span className="text-[var(--text-muted)]">
                      {analysis.source === 'live-ai'
                        ? 'Live AI'
                        : analysis.source === 'sim-ai'
                          ? 'Simulated AI'
                          : 'Local analyzer'}
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">{fmtTime(analysis.analyzedAt)}</span>
                  </div>
                </div>
                <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] list-disc pl-5 leading-relaxed">
                  {analysis.findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>

              <div className="surface-elevated rounded-lg p-3.5">
                <div className="text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                  Safe minimal-diff patch strategy
                </div>
                <ol className="space-y-1 text-xs text-[var(--text-secondary)] list-decimal pl-5 leading-relaxed">
                  {analysis.patchSteps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>

              {analysis.fixedSnippet && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Suggested patch snippet</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyToClipboard(analysis.fixedSnippet || '');
                        onToast(ok ? 'Snippet copied' : 'Copy failed', ok ? 'success' : 'error');
                      }}
                      className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                    >
                      Copy snippet
                    </button>
                  </div>
                  <pre className="terminal-shell rounded-lg p-3 text-xs leading-relaxed overflow-auto max-h-40 whitespace-pre-wrap">
                    {analysis.fixedSnippet}
                  </pre>
                </div>
              )}

              <div className="flex-1 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div
                    className="inline-flex rounded-lg p-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                    role="group"
                    aria-label="Prompt output format"
                  >
                    <button
                      type="button"
                      onClick={() => onUpdateDraft({ promptTarget: 'aistudio' })}
                      className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap ${
                        draft.promptTarget === 'aistudio'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Fix prompt
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateDraft({ promptTarget: 'github' })}
                      className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap ${
                        draft.promptTarget === 'github'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      GitHub issue
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy prompt
                  </button>
                </div>
                <pre className="terminal-shell rounded-lg p-3.5 text-xs leading-relaxed overflow-auto max-h-[300px] whitespace-pre-wrap">
                  {draft.promptTarget === 'aistudio' ? analysis.aiStudioPrompt : analysis.githubIssue}
                </pre>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 space-y-2">
              <Sparkles className="w-8 h-8 text-[var(--text-muted)]" />
              <div className="font-semibold text-[var(--text-primary)]">Ready to diagnose</div>
              <p className="text-xs text-[var(--text-secondary)] max-w-xs leading-relaxed">
                Paste an error log and click Run Live AI Diagnose (uses your Command Gateway /ai/diagnose route) or
                Local analyzer for instant offline triage.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
