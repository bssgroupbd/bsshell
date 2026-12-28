import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CheckCircle2, KeyRound, Send, Webhook, X } from 'lucide-react';
import type { CommandGatewaySettings, LogLevel, Project, TerminalLog, WebhookBuilderState } from '../types';
import { TERMINAL_COMMANDS, WEBHOOK_TEMPLATES } from '../data/seed';
import { GATEWAY_BASE } from '../utils/bssLogic';
import { downloadTextFile, fmtTime } from '../utils/formatters';

interface TerminalViewProps {
  project: Project | null;
  projects: Project[];
  logs: TerminalLog[];
  commandHistory: string[];
  builder: WebhookBuilderState;
  commandGateway: CommandGatewaySettings;
  activeAccountLabel?: string;
  onUpdateBuilder: (patch: Partial<WebhookBuilderState>) => void;
  onOpenCommandGateway: () => void;
  onClearLogs: () => void;
  onRunCommand: (raw: string) => Promise<void>;
  onExecuteWebhook: (params: {
    method: 'POST' | 'GET';
    url: string;
    headers?: Record<string, string>;
    payload?: string | null;
    label: string;
  }) => Promise<void>;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

const LEVEL_COLORS: Record<LogLevel, string> = {
  cmd: '#38BDF8',
  success: '#34D399',
  warning: '#FBBF24',
  error: '#FB7185',
  info: '#A5B4FC',
  system: '#22D3EE',
  muted: '#7B8CA8',
  output: '#E2E8F0',
};

export function TerminalView({
  project,
  projects,
  logs,
  commandHistory,
  builder,
  commandGateway,
  activeAccountLabel,
  onUpdateBuilder,
  onOpenCommandGateway,
  onClearLogs,
  onRunCommand,
  onExecuteWebhook,
  onToast,
}: TerminalViewProps) {
  const [command, setCommand] = useState('');
  const [histIdx, setHistIdx] = useState(-1);
  const [busy, setBusy] = useState(false);
  const outputRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [logs]);

  let jsonValid = true;
  let jsonError = '';
  try {
    JSON.parse(builder.payload || '{}');
  } catch (err) {
    jsonValid = false;
    jsonError = err instanceof Error ? err.message : 'Invalid JSON';
  }

  const targetUrl =
    builder.useFallback && project?.fallbackWorkerUrl
      ? project.fallbackWorkerUrl
      : project?.gatewayUrl || `${GATEWAY_BASE}/${project?.slug || 'core'}/webhook`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const raw = command.trim();
    if (!raw || busy) return;
    setCommand('');
    setHistIdx(-1);
    setBusy(true);
    try {
      await onRunCommand(raw);
    } finally {
      setBusy(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (commandHistory.length && histIdx < commandHistory.length - 1) {
        const next = histIdx + 1;
        setHistIdx(next);
        setCommand(commandHistory[next]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx > 0) {
        const next = histIdx - 1;
        setHistIdx(next);
        setCommand(commandHistory[next]);
      } else {
        setHistIdx(-1);
        setCommand('');
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const parts = command.split(/\s+/);
      if (parts.length <= 1) {
        const match = TERMINAL_COMMANDS.find(c => c.startsWith(parts[0].toLowerCase()));
        if (match) {
          setCommand(
            match +
              (['use', 'verify', 'send', 'curl', 'gh-issue', 'gh-dispatch', 'alert', 'diagnose'].includes(match)
                ? ' '
                : ''),
          );
        }
      } else if (parts[0] === 'use') {
        const match = projects.find(p => p.slug.startsWith((parts[1] || '').toLowerCase()));
        if (match) setCommand(`use ${match.slug}`);
      }
    }
  };

  const handlePrettify = () => {
    try {
      const pretty = JSON.stringify(JSON.parse(builder.payload), null, 2);
      onUpdateBuilder({ payload: pretty });
      onToast('JSON formatted', 'success');
    } catch {
      onToast('Fix JSON syntax first', 'error');
    }
  };

  const handleSendPost = async () => {
    if (!jsonValid) {
      onToast('Invalid JSON payload', 'error');
      return;
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (builder.customHeadersEnabled) {
      builder.customHeaders.forEach(h => {
        const k = h.key.trim();
        if (!k) return;
        const v =
          h.value.trim() || (k.toLowerCase() === 'x-webhook-secret' && project?.webhookSecret ? project.webhookSecret : '');
        if (v) headers[k] = v;
      });
    }
    setBusy(true);
    try {
      await onExecuteWebhook({
        method: 'POST',
        url: targetUrl,
        headers,
        payload: builder.payload,
        label: builder.template,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestGet = async () => {
    const token = project?.verifyToken || 'demo_token';
    const challenge = `bssshell_${Date.now().toString().slice(-5)}`;
    const url = `${targetUrl}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=${challenge}`;
    setBusy(true);
    try {
      await onExecuteWebhook({
        method: 'GET',
        url,
        label: 'GET Verify Token',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportLogs = () => {
    const text = logs.map(l => `[${l.ts}] [${l.level.toUpperCase()}] ${l.text}`).join('\n');
    downloadTextFile(`bssshell-logs-${project?.slug || 'core'}.txt`, text);
    onToast('Terminal logs downloaded', 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Cloud Shell terminal &amp; webhook builder
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5 break-all">
            Target: <code className="font-mono-tabular text-[13px] text-[var(--text-primary)]">{targetUrl}</code>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenCommandGateway}
            className="btn-secondary rounded-lg px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{activeAccountLabel ? `CF: ${activeAccountLabel} ·` : 'Gateway:'}</span>
            <span style={{ color: commandGateway.simulateMode ? 'var(--accent-text)' : 'var(--success)' }}>
              {commandGateway.simulateMode ? 'Simulate' : 'Live'}
            </span>
          </button>
          <label className="inline-flex items-center gap-2 surface-card rounded-lg px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={builder.simulateMode}
              onChange={e => onUpdateBuilder({ simulateMode: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent)]"
            />
            <span>Simulate (dry-run)</span>
          </label>
          {!builder.simulateMode && (
            <label className="inline-flex items-center gap-2 surface-card rounded-lg px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={builder.useServerProxy}
                onChange={e => onUpdateBuilder({ useServerProxy: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)]"
              />
              <span>Via server proxy</span>
            </label>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Terminal Shell */}
        <section className="xl:col-span-7 terminal-shell rounded-xl flex flex-col overflow-hidden min-h-[460px] lg:h-[600px]">
          <div className="terminal-header px-4 py-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-mono-tabular text-slate-300">
              bss@shell:{project?.slug || 'core'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportLogs}
                className="text-xs px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap"
              >
                Export logs
              </button>
              <button
                type="button"
                onClick={onClearLogs}
                className="text-xs px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap"
              >
                Clear
              </button>
            </div>
          </div>

          <div ref={outputRef} className="flex-1 overflow-y-auto p-4 space-y-1.5 text-xs leading-relaxed">
            {logs.map((entry, idx) => (
              <div key={`${entry.ts}_${idx}`} className="flex items-start gap-2.5">
                <span className="text-slate-500 shrink-0 select-none font-mono-tabular">
                  [{fmtTime(entry.ts)}]
                </span>
                <pre
                  className="m-0 whitespace-pre-wrap break-words font-mono-tabular flex-1"
                  style={{ color: LEVEL_COLORS[entry.level] || '#E2E8F0' }}
                >
                  {entry.text}
                </pre>
              </div>
            ))}
          </div>

          <div className="px-4 py-2 border-t border-slate-800/80 bg-[#071024] flex items-center gap-1.5 overflow-x-auto">
            <span className="text-[11px] font-mono-tabular text-slate-500 shrink-0 mr-1">Actions:</span>
            {(
              [
                ['gh-runs', 'gh-runs', true],
                ['gh-issue', `gh-issue Fix webhook bug | Repro steps for ${project?.slug || 'core'}`, false],
                ['gh-dispatch', `gh-dispatch ${project?.defaultWorkflow || 'deploy.yml'} main`, false],
                ['alert', `alert Deploy complete for ${project?.slug || 'core'}`, false],
                ['diagnose', 'diagnose CORS preflight blocked on OPTIONS', false],
              ] as const
            ).map(([label, cmd, runNow]) => (
              <button
                key={label}
                type="button"
                disabled={busy}
                onClick={() => {
                  if (runNow) {
                    setBusy(true);
                    void onRunCommand(cmd).finally(() => setBusy(false));
                  } else {
                    setCommand(cmd);
                    document.getElementById('bss-term-input')?.focus();
                  }
                }}
                className="text-[11px] font-mono-tabular px-2 py-1 rounded bg-slate-800/90 hover:bg-slate-700 text-slate-200 whitespace-nowrap shrink-0 transition-colors"
              >
                {label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-slate-800 px-4 py-3 flex items-center gap-2 bg-[#050B1A]"
          >
            <label htmlFor="bss-term-input" className="text-xs font-mono-tabular text-cyan-400 shrink-0">
              bss@shell:{project?.slug || 'core'}$
            </label>
            <input
              id="bss-term-input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={command}
              onChange={e => setCommand(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="help | gh-runs | gh-issue Title | Body | gh-dispatch | alert | diagnose"
              className="bg-transparent border-0 outline-none text-slate-100 placeholder:text-slate-500 text-xs font-mono-tabular w-full"
            />
          </form>
        </section>

        {/* Webhook Builder Panel */}
        <section className="xl:col-span-5 surface-card rounded-xl p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)] inline-flex items-center gap-2">
              <Webhook className="w-4 h-4 text-[var(--accent)]" />
              Webhook builder
            </h2>
            <span
              className="text-xs font-medium"
              style={{ color: jsonValid ? 'var(--success)' : 'var(--danger)' }}
            >
              {jsonValid ? 'Valid JSON' : 'Invalid JSON'}
            </span>
          </div>

          {project?.fallbackWorkerUrl && (
            <label className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer min-w-0">
              <input
                type="checkbox"
                checked={builder.useFallback}
                onChange={e => onUpdateBuilder({ useFallback: e.target.checked })}
                className="w-3.5 h-3.5 mt-0.5 shrink-0 accent-[var(--accent)]"
              />
              <span className="min-w-0">
                <span className="text-[var(--text-primary)] font-medium">Use fallback worker</span>
                <span className="block font-mono-tabular text-[11px] text-[var(--text-muted)] truncate">
                  {project.fallbackWorkerUrl}
                </span>
              </span>
            </label>
          )}

          <div>
            <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">Preset templates</div>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(WEBHOOK_TEMPLATES).map(tpl => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() =>
                    onUpdateBuilder({
                      template: tpl,
                      payload: JSON.stringify(WEBHOOK_TEMPLATES[tpl](project?.slug || 'core'), null, 2),
                    })
                  }
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    builder.template === tpl
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/40'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tpl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 flex flex-col min-h-[160px]">
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="wb-payload" className="text-xs font-medium text-[var(--text-secondary)]">
                JSON payload
              </label>
              <button
                type="button"
                onClick={handlePrettify}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                Format JSON
              </button>
            </div>
            <textarea
              id="wb-payload"
              rows={7}
              spellCheck={false}
              value={builder.payload}
              onChange={e => onUpdateBuilder({ payload: e.target.value })}
              className="input-base rounded-lg px-3 py-2.5 text-xs font-mono-tabular flex-1 w-full"
            />
            {!jsonValid && <div className="text-xs mt-1 text-[var(--danger)]">{jsonError}</div>}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={builder.customHeadersEnabled}
                  onChange={e => onUpdateBuilder({ customHeadersEnabled: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--accent)]"
                />
                <span>Custom headers</span>
              </label>
              {builder.customHeadersEnabled && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBuilder({ customHeaders: [...builder.customHeaders, { key: '', value: '' }] })
                  }
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  + Add header
                </button>
              )}
            </div>

            {builder.customHeadersEnabled && (
              <div className="space-y-1.5">
                {builder.customHeaders.map((h, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={h.key}
                      onChange={e => {
                        const next = builder.customHeaders.map((item, i) =>
                          i === idx ? { ...item, key: e.target.value } : item,
                        );
                        onUpdateBuilder({ customHeaders: next });
                      }}
                      placeholder="Header name"
                      aria-label={`Header ${idx + 1} name`}
                      className="input-base rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular w-2/5"
                    />
                    <input
                      value={h.value}
                      onChange={e => {
                        const next = builder.customHeaders.map((item, i) =>
                          i === idx ? { ...item, value: e.target.value } : item,
                        );
                        onUpdateBuilder({ customHeaders: next });
                      }}
                      placeholder={
                        h.key.toLowerCase().includes('secret') && project?.webhookSecret
                          ? 'Uses project secret if blank'
                          : 'Value'
                      }
                      aria-label={`Header ${idx + 1} value`}
                      className="input-base rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = builder.customHeaders.filter((_, i) => i !== idx);
                        onUpdateBuilder({ customHeaders: next });
                      }}
                      className="btn-ghost p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)]"
                      aria-label={`Remove header ${idx + 1}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={handleSendPost}
              className="btn-primary rounded-lg px-3 py-2.5 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 touch-target whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Send POST
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleTestGet}
              className="btn-secondary rounded-lg px-3 py-2.5 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 touch-target whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Test GET verify
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
