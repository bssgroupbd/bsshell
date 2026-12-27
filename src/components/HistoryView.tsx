import { useState } from 'react';
import { Download } from 'lucide-react';
import type { Project, RequestRecord } from '../types';
import { downloadTextFile, fmtDateTime } from '../utils/formatters';
import { Modal } from './Modal';

interface HistoryViewProps {
  history: RequestRecord[];
  projects: Project[];
  searchFilter: string;
  onClear: () => void;
  onReplay: (record: RequestRecord) => Promise<void>;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function HistoryView({ history, projects, searchFilter, onClear, onReplay, onToast }: HistoryViewProps) {
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [inspected, setInspected] = useState<RequestRecord | null>(null);

  const q = searchFilter.trim().toLowerCase();
  const filtered = history.filter(r => {
    if (projectFilter !== 'all' && r.projectId !== projectFilter) return false;
    if (statusFilter === '2xx' && !(r.status >= 200 && r.status < 300)) return false;
    if (statusFilter === 'err' && r.status >= 200 && r.status < 300) return false;
    if (statusFilter === 'sim' && r.mode !== 'SIM') return false;
    if (q && !(r.url.toLowerCase().includes(q) || String(r.status).includes(q))) return false;
    return true;
  });

  const statusColor = (s: number) =>
    s >= 200 && s < 300 ? 'var(--success)' : s === 0 || s >= 500 ? 'var(--danger)' : 'var(--warning)';

  const handleExport = () => {
    downloadTextFile('bssshell-request-history.json', JSON.stringify(history, null, 2), 'application/json');
    onToast('Request history exported', 'success');
  };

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
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            className="btn-secondary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export JSON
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

      <div className="surface-card rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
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
                  return (
                    <tr key={r.id} className="hover:bg-[var(--bg-elevated)]/60">
                      <td className="px-4 py-3 text-[var(--text-muted)] whitespace-nowrap tabular-nums">
                        {fmtDateTime(r.ts)}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[var(--text-secondary)] whitespace-nowrap">
                        {proj?.slug || 'core'}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        {r.method}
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
                  <td colSpan={7} className="px-4 py-10 text-center text-[var(--text-muted)]">
                    No logged requests match the selected filters.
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
