import { useState } from 'react';
import { Download, FileJson, RotateCcw } from 'lucide-react';
import type {
  ErrorItem,
  Project,
  RequestRecord,
  TerminalLog,
  WebhookTestSuiteRun,
} from '../types';
import {
  buildAuditExportFilename,
  buildProjectAuditExport,
  sanitizeRequestRecordForAudit,
} from '../utils/auditExport';
import { downloadTextFile, fmtDateTime } from '../utils/formatters';
import {
  computeHistoryMethodCounts,
  filterRequestHistory,
  HISTORY_HTTP_METHODS,
  type HistoryMethodFilter,
} from '../utils/historyFilter';
import { Modal } from './Modal';

interface HistoryViewProps {
  history: RequestRecord[];
  projects: Project[];
  activeProject: Project | null;
  terminalLogs: TerminalLog[];
  errors: ErrorItem[];
  webhookTestRuns: WebhookTestSuiteRun[];
  searchFilter: string;
  onClear: () => void;
  onReplay: (record: RequestRecord) => Promise<void>;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

const METHOD_PILL_ACTIVE: Record<HistoryMethodFilter, string> = {
  ALL: 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)] shadow-sm',
  GET: 'bg-[var(--info-soft)] text-[var(--info)] border-[var(--info)]/35',
  POST: 'bg-[var(--success-soft)] text-[var(--success)] border-[var(--success)]/35',
  PUT: 'bg-[var(--warning-soft)] text-[var(--warning)] border-[var(--warning)]/35',
  DELETE: 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger)]/35',
};

const METHOD_TEXT_COLOR: Record<string, string> = {
  GET: 'var(--info)',
  POST: 'var(--success)',
  PUT: 'var(--warning)',
  DELETE: 'var(--danger)',
};

export function HistoryView({
  history,
  projects,
  activeProject,
  terminalLogs,
  errors,
  webhookTestRuns,
  searchFilter,
  onClear,
  onReplay,
  onToast,
}: HistoryViewProps) {
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState<HistoryMethodFilter>('ALL');
  const [inspected, setInspected] = useState<RequestRecord | null>(null);

  const methodCounts = computeHistoryMethodCounts(history, {
    projectFilter,
    statusFilter,
    searchQuery: searchFilter,
  });

  const filtered = filterRequestHistory(history, {
    projectFilter,
    statusFilter,
    methodFilter,
    searchQuery: searchFilter,
  });

  const hasActiveFilters = projectFilter !== 'all' || statusFilter !== 'all' || methodFilter !== 'ALL';

  const statusColor = (s: number) =>
    s >= 200 && s < 300 ? 'var(--success)' : s === 0 || s >= 500 ? 'var(--danger)' : 'var(--warning)';

  const handleExport = () => {
    const sanitized = history.map(sanitizeRequestRecordForAudit);
    downloadTextFile('bssshell-request-history.json', JSON.stringify(sanitized, null, 2), 'application/json');
    onToast('Sanitized request history exported', 'success');
  };

  const handleExportProjectAudit = () => {
    const targetProject =
      projectFilter !== 'all'
        ? projects.find(p => p.id === projectFilter) || activeProject
        : activeProject;
    const bundle = buildProjectAuditExport({
      project: targetProject,
      requestHistory: history,
      terminalLogs,
      errors,
      webhookTestRuns,
    });
    const filename = buildAuditExportFilename(targetProject?.slug, bundle.exportedAt);
    downloadTextFile(filename, JSON.stringify(bundle, null, 2), 'application/json');
    onToast(
      `Downloaded ${filename} (${bundle.summary.requestCount} requests, ${bundle.summary.auditLogCount} audit logs)`,
      'success',
    );
  };

  const handleResetFilters = () => {
    setProjectFilter('all');
    setStatusFilter('all');
    setMethodFilter('ALL');
  };

  const methodPills: HistoryMethodFilter[] = ['ALL', ...HISTORY_HTTP_METHODS];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Request history &amp; monitoring
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Logged webhook and API tests with masked header inspection and one-click replay.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="export-project-audit-json"
            onClick={handleExportProjectAudit}
            className="btn-primary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileJson className="w-4 h-4" />
            Export audit JSON
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="btn-secondary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export history
          </button>
          <button
            type="button"
            onClick={onClear}
            className="btn-danger rounded-lg px-3 py-2 text-xs sm:text-sm font-medium whitespace-nowrap"
          >
            Clear history
          </button>
        </div>
      </div>

      <div className="surface-card rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter history by project"
              value={projectFilter}
              onChange={e => setProjectFilter(e.target.value)}
              className="input-base rounded-lg px-2.5 py-1.5 text-xs"
            >
              <option value="all">All projects</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter history by status"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="input-base rounded-lg px-2.5 py-1.5 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="2xx">2xx success</option>
              <option value="err">4xx / 5xx / network</option>
              <option value="sim">Simulated only</option>
            </select>
          </div>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {filtered.length} request{filtered.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* HTTP Method Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-[11px] font-medium text-[var(--text-muted)] mr-1">Method</span>
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter history by HTTP method"
          >
            {methodPills.map(method => {
              const active = methodFilter === method;
              const count = methodCounts[method];
              const label = method === 'ALL' ? 'All' : method;
              return (
                <button
                  key={method}
                  type="button"
                  aria-pressed={active}
                  data-testid={`history-method-pill-${method.toLowerCase()}`}
                  onClick={() => setMethodFilter(active && method !== 'ALL' ? 'ALL' : method)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold font-mono-tabular transition-colors whitespace-nowrap ${
                    active
                      ? METHOD_PILL_ACTIVE[method]
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>{label}</span>
                  <span className={active ? 'opacity-80' : 'text-[var(--text-muted)]'}>{count}</span>
                </button>
              );
            })}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reset filters
            </button>
          )}
        </div>
      </div>

      <div className="surface-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-elevated)] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Time</th>
                <th className="px-4 py-3 font-semibold">Project</th>
                <th className="px-4 py-3 font-semibold">Method</th>
                <th className="px-4 py-3 font-semibold">Endpoint</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Latency</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filtered.length ? (
                filtered.map(r => {
                  const proj = projects.find(p => p.id === r.projectId);
                  const methodKey = r.method.toUpperCase();
                  return (
                    <tr key={r.id} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                      <td className="px-4 py-3 text-[var(--text-muted)] whitespace-nowrap tabular-nums">
                        {fmtDateTime(r.ts)}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {proj?.slug || 'core'}
                      </td>
                      <td
                        className="px-4 py-3 font-mono-tabular font-semibold whitespace-nowrap"
                        style={{ color: METHOD_TEXT_COLOR[methodKey] || 'var(--text-primary)' }}
                      >
                        {methodKey}
                      </td>
                      <td
                        className="px-4 py-3 font-mono-tabular text-[var(--text-secondary)] max-w-[260px] truncate"
                        title={r.url}
                      >
                        {r.url}
                      </td>
                      <td
                        className="px-4 py-3 font-mono-tabular font-semibold whitespace-nowrap"
                        style={{ color: statusColor(r.status) }}
                      >
                        {r.status === 0 ? 'ERR' : r.status} · {r.mode}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[var(--text-primary)] whitespace-nowrap text-right">
                        {r.latencyMs}ms
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setInspected(r)}
                          className="btn-secondary rounded-md px-2.5 py-1 text-xs font-medium"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => onReplay(r)}
                          className="btn-primary rounded-md px-2.5 py-1 text-xs font-medium"
                        >
                          Replay
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center space-y-2.5">
                    <div className="text-[var(--text-muted)]">
                      No logged requests match the selected filters.
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset filters
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(inspected)}
        onClose={() => setInspected(null)}
        title={inspected ? `${inspected.method} ${inspected.url}` : 'Request details'}
        maxWidth="max-w-2xl"
        footer={
          inspected && (
            <>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = inspected;
                  setInspected(null);
                  onReplay(target);
                }}
                className="btn-primary rounded-lg px-4 py-2 text-sm font-medium"
              >
                Replay request
              </button>
            </>
          )
        }
      >
        {inspected && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
              <span className="font-semibold" style={{ color: statusColor(inspected.status) }}>
                Status: {inspected.status || 'Network/CORS'}
              </span>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span className="text-[var(--text-secondary)]">{inspected.latencyMs}ms</span>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span className="text-[var(--text-secondary)]">{inspected.mode}</span>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span className="text-[var(--text-muted)]">{fmtDateTime(inspected.ts)}</span>
            </div>

            <div>
              <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Request headers (masked)
              </div>
              <pre className="terminal-shell rounded-lg p-3 text-xs overflow-x-auto">
                {JSON.stringify(inspected.headers || {}, null, 2)}
              </pre>
            </div>

            {inspected.payload && (
              <div>
                <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">Request payload</div>
                <pre className="terminal-shell rounded-lg p-3 text-xs overflow-x-auto">{inspected.payload}</pre>
              </div>
            )}

            <div>
              <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Response / diagnostic
              </div>
              <pre className="terminal-shell rounded-lg p-3 text-xs overflow-x-auto max-h-60 whitespace-pre-wrap">
                {inspected.response}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
