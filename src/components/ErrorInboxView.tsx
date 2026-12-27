import { useState } from 'react';
import { CheckCircle2, Plus, Sparkles, Zap } from 'lucide-react';
import type { ErrorItem, ErrorSeverity, Project } from '../types';
import { fmtDateTime } from '../utils/formatters';
import { Modal } from './Modal';

interface ErrorInboxViewProps {
  errors: ErrorItem[];
  projects: Project[];
  activeProjectId: string;
  searchFilter: string;
  onAddSample: () => void;
  onAddRawError: (item: {
    severity: ErrorSeverity;
    title: string;
    source: string;
    stackHint: string;
    issueType: string;
    count: number;
    message: string;
    stack: string;
  }) => void;
  onSendToAdvisor: (err: ErrorItem) => void;
  onToggleResolved: (id: string) => void;
  onDismiss: (id: string) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function ErrorInboxView({
  errors,
  projects,
  activeProjectId,
  searchFilter,
  onAddSample,
  onAddRawError,
  onSendToAdvisor,
  onToggleResolved,
  onDismiss,
  onToast,
}: ErrorInboxViewProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | ErrorSeverity>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'active'>('all');
  const [statusFilter, setStatusFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [rawInput, setRawInput] = useState('');

  const q = searchFilter.trim().toLowerCase();
  const filtered = errors.filter(e => {
    if (scopeFilter === 'active' && e.projectId !== activeProjectId) return false;
    if (severityFilter !== 'all' && e.severity !== severityFilter) return false;
    if (statusFilter !== 'all' && e.status !== statusFilter) return false;
    if (q && !(e.title.toLowerCase().includes(q) || e.message.toLowerCase().includes(q))) return false;
    return true;
  });

  const severityColor = (s: ErrorSeverity) =>
    s === 'critical' ? 'var(--danger)' : s === 'error' ? 'var(--warning)' : 'var(--info)';

  const handleSubmitRaw = () => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      onToast('Enter error JSON or message text', 'warning');
      return;
    }
    let parsed: Partial<ErrorItem & { error?: string }>;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = {
        severity: 'error',
        title: trimmed.split('\n')[0].slice(0, 90),
        message: trimmed,
        stack: trimmed,
      };
    }
    const sev: ErrorSeverity =
      parsed.severity === 'critical' || parsed.severity === 'error' || parsed.severity === 'warning'
        ? parsed.severity
        : 'error';
    onAddRawError({
      severity: sev,
      title: String(parsed.title || parsed.error || 'Captured Runtime Error'),
      source: String(parsed.source || 'Manual Import'),
      stackHint: String(parsed.stackHint || 'React/Vite'),
      issueType: String(parsed.issueType || 'Runtime Bug'),
      count: Number(parsed.count) || 1,
      message: String(parsed.message || parsed.title || trimmed),
      stack: String(parsed.stack || parsed.message || trimmed),
    });
    setRawInput('');
    setPasteModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Live error inbox
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Grouped exceptions across projects with direct handoff to the Bug Fix Advisor.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAddSample}
            className="btn-secondary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Zap className="w-4 h-4" />
            Load sample
          </button>
          <button
            type="button"
            onClick={() => setPasteModalOpen(true)}
            className="btn-primary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Paste error JSON
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="surface-card rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-lg p-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          role="group"
          aria-label="Filter by severity"
        >
          {(['all', 'critical', 'error', 'warning'] as const).map(s => (
            <button
              key={s}
              type="button"
              onClick={() => setSeverityFilter(s)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                severityFilter === s
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter errors by project scope"
            value={scopeFilter}
            onChange={e => setScopeFilter(e.target.value as 'all' | 'active')}
            className="input-base rounded-lg px-2.5 py-1.5 text-xs"
          >
            <option value="all">All projects</option>
            <option value="active">Active project only</option>
          </select>
          <select
            aria-label="Filter errors by status"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'open' | 'resolved' | 'all')}
            className="input-base rounded-lg px-2.5 py-1.5 text-xs"
          >
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="all">All statuses</option>
          </select>
        </div>
      </div>

      {/* Error List */}
      <div className="space-y-3">
        {filtered.length ? (
          filtered.map(err => {
            const proj = projects.find(p => p.id === err.projectId);
            return (
              <article key={err.id} className="surface-card rounded-xl p-5 space-y-3">
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs mb-1.5 tabular-nums">
                    <span className="font-semibold capitalize" style={{ color: severityColor(err.severity) }}>
                      {err.severity}
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="font-mono-tabular text-[var(--text-secondary)]">{proj?.slug || 'core'}</span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="text-[var(--text-secondary)]">{err.source || 'App'}</span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="text-[var(--text-muted)]">
                      {err.count} event{err.count === 1 ? '' : 's'}
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="text-[var(--text-muted)]">{fmtDateTime(err.lastSeen)}</span>
                    {err.status === 'resolved' && (
                      <>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                        <span className="font-medium text-[var(--success)]">Resolved</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] break-words">
                    {err.title}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 break-words leading-relaxed">
                    {err.message}
                  </p>
                </div>

                <details className="surface-elevated rounded-lg overflow-hidden">
                  <summary className="px-3 py-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer hover:text-[var(--text-primary)]">
                    Inspect stack trace
                  </summary>
                  <pre className="px-3 pb-3 pt-1 text-xs font-mono-tabular text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap">
                    {err.stack}
                  </pre>
                </details>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => onSendToAdvisor(err)}
                    className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Send to Fix Advisor
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleResolved(err.id)}
                    className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                  >
                    {err.status === 'open' ? 'Mark resolved' : 'Reopen'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismiss(err.id)}
                    className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--danger)] whitespace-nowrap"
                  >
                    Dismiss
                  </button>
                </div>
              </article>
            );
          })
        ) : (
          <div className="surface-card rounded-xl p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 mx-auto text-[var(--success)]" />
            <div className="font-semibold text-[var(--text-primary)]">Inbox zero for current filters</div>
            <p className="text-sm text-[var(--text-secondary)]">
              Paste raw error JSON or load a sample event to test triage.
            </p>
          </div>
        )}
      </div>

      <Modal
        open={pasteModalOpen}
        onClose={() => setPasteModalOpen(false)}
        title="Add or paste raw error JSON"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPasteModalOpen(false)}
              className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmitRaw}
              className="btn-primary rounded-lg px-4 py-2 text-sm font-medium"
            >
              Add to inbox
            </button>
          </>
        }
      >
        <p className="text-xs text-[var(--text-secondary)]">
          Paste JSON containing <code className="font-mono-tabular">title</code>,{' '}
          <code className="font-mono-tabular">severity</code> (critical, error, or warning),{' '}
          <code className="font-mono-tabular">message</code>, and <code className="font-mono-tabular">stack</code> — or
          paste plain error text.
        </p>
        <textarea
          rows={8}
          value={rawInput}
          onChange={e => setRawInput(e.target.value)}
          placeholder='{"severity":"critical","title":"502 Bad Gateway on /minmax/webhook","message":"Upstream ERP timeout","stack":"TimeoutError: fetch failed..."}'
          className="input-base rounded-lg px-3 py-2.5 text-xs font-mono-tabular w-full"
        />
      </Modal>
    </div>
  );
}
