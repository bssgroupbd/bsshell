import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  FolderOpen,
  Gauge,
  GitBranch,
  Globe,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { CloudflareAccountProfile, ErrorItem, Project, RequestRecord } from '../types';
import { sanitizeExternalUrl } from '../utils/bssLogic';
import { copyToClipboard, fmtDateTime } from '../utils/formatters';
import {
  filterProjectsByCloudflareAccount,
  resolveProjectCloudflareAccount,
} from '../utils/orchestrator';
import { buildProjectLatencySeries } from '../utils/webhookTests';
import {
  summarizeHealthMatrix,
  type HealthMatrixCellResult,
} from '../utils/healthMatrix';
import { AnimatedCounter } from './AnimatedCounter';
import { HealthMatrixPanel } from './HealthMatrixPanel';
import { LatencySparkline } from './LatencySparkline';
import { OverviewLatencyChart } from './OverviewLatencyChart';
import { Modal } from './Modal';

interface OverviewViewProps {
  projects: Project[];
  activeProjectId: string;
  cloudflareAccounts: CloudflareAccountProfile[];
  defaultCloudflareAccountId: string;
  errors: ErrorItem[];
  requestHistory: RequestRecord[];
  searchFilter: string;
  onNewProject: () => void;
  onEditProject: (project: Project) => void;
  onOpenBackup: () => void;
  onOpenTerminal: (projectId: string) => void;
  onTestHealth: (project: Project) => void;
  onDuplicateProject: (project: Project) => void;
  onToggleArchive: (project: Project) => void;
  onDeleteProject: (projectId: string) => void;
  onOpenProjectTests: (projectId: string) => void;
  executionMode: 'SIM' | 'PROXY' | 'LIVE';
  onChangeExecutionMode: (mode: 'SIM' | 'PROXY' | 'LIVE') => void;
  matrixResults: Record<string, HealthMatrixCellResult>;
  matrixRunningKeys: Set<string>;
  matrixSweeping: boolean;
  matrixProgress: { done: number; total: number };
  onRunHealthMatrix: (projects: Project[]) => void;
  onClearHealthMatrix: () => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function OverviewView({
  projects,
  activeProjectId,
  cloudflareAccounts,
  defaultCloudflareAccountId,
  errors,
  requestHistory,
  searchFilter,
  onNewProject,
  onEditProject,
  onOpenBackup,
  onOpenTerminal,
  onTestHealth,
  onDuplicateProject,
  onToggleArchive,
  onDeleteProject,
  onOpenProjectTests,
  executionMode,
  onChangeExecutionMode,
  matrixResults,
  matrixRunningKeys,
  matrixSweeping,
  matrixProgress,
  onRunHealthMatrix,
  onClearHealthMatrix,
  onToast,
}: OverviewViewProps) {
  const [filter, setFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);

  const effectiveAccountFilter =
    accountFilter !== 'all' && cloudflareAccounts.some(a => a.id === accountFilter) ? accountFilter : 'all';

  const activeCount = projects.filter(p => !p.archived).length;
  const archivedCount = projects.filter(p => p.archived).length;
  const openErrors = errors.filter(e => e.status === 'open').length;
  const latencySamples = requestHistory.filter(r => typeof r.latencyMs === 'number');
  const avgLatency = latencySamples.length
    ? Math.round(latencySamples.reduce((sum, r) => sum + r.latencyMs, 0) / latencySamples.length)
    : 0;

  const q = searchFilter.trim().toLowerCase();
  const accountScopedProjects = filterProjectsByCloudflareAccount(
    projects,
    effectiveAccountFilter,
    cloudflareAccounts,
    defaultCloudflareAccountId,
  );
  const visibleProjects = accountScopedProjects.filter(p => {
    if (filter === 'active' && p.archived) return false;
    if (filter === 'archived' && !p.archived) return false;
    if (q && !(p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q))) return false;
    return true;
  });

  const activeMatrixProjects = accountScopedProjects.filter(p => !p.archived);
  const accountScopedIds =
    effectiveAccountFilter !== 'all' ? new Set(accountScopedProjects.map(p => p.id)) : undefined;
  const matrixSummary = summarizeHealthMatrix(activeMatrixProjects, matrixResults, matrixRunningKeys);

  const handleCopy = async (url: string) => {
    const ok = await copyToClipboard(url);
    onToast(ok ? 'URL copied' : 'Copy failed', ok ? 'success' : 'error');
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Projects hub
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Multi-project routing, webhooks, and live diagnostics for{' '}
            <code className="font-mono-tabular text-[13px] text-[var(--text-primary)]">api.bssgroupbd.com</code>
          </p>
        </div>
        <div className="flex items-center flex-wrap gap-2 shrink-0">
          <button
            type="button"
            disabled={matrixSweeping || activeMatrixProjects.length === 0}
            data-testid="btn-test-all-endpoints"
            onClick={() => onRunHealthMatrix(activeMatrixProjects)}
            className="btn-primary rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Activity className={`w-4 h-4 ${matrixSweeping ? 'animate-pulse' : ''}`} />
            {matrixSweeping
              ? `Testing ${matrixProgress.done}/${matrixProgress.total}…`
              : 'Test all endpoints'}
          </button>
          <button
            type="button"
            onClick={onOpenBackup}
            className="btn-secondary rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Archive className="w-4 h-4" />
            Backup JSON
          </button>
        </div>
      </div>

      {/* KPI Strip — Flat single-elevation hairline grid with counting animations & hover micro-interactions */}
      <div className="surface-card rounded-xl grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        <div
          data-tone="accent"
          data-testid="kpi-active-projects"
          className="kpi-metric-card row-stagger-0 p-4 sm:p-5 border-b border-r border-[var(--border-subtle)] lg:border-b-0"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">Active projects</span>
            <Layers className="kpi-icon w-4 h-4 shrink-0" aria-hidden="true" />
          </div>
          <div className="kpi-value text-2xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
            <AnimatedCounter value={activeCount} durationMs={480} />
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            <AnimatedCounter value={archivedCount} durationMs={420} /> archived
          </div>
        </div>

        <div
          data-tone={openErrors > 0 ? 'danger' : 'success'}
          data-testid="kpi-open-errors"
          className="kpi-metric-card row-stagger-1 p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">Open error groups</span>
            {openErrors > 0 ? (
              <AlertTriangle className="kpi-icon w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="kpi-icon w-4 h-4 shrink-0" aria-hidden="true" />
            )}
          </div>
          <div
            className="kpi-value text-2xl font-bold mt-1.5 tabular-nums"
            style={{ color: openErrors > 0 ? 'var(--danger)' : 'var(--success)' }}
          >
            <AnimatedCounter value={openErrors} durationMs={520} />
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            <AnimatedCounter value={errors.length} durationMs={520} /> total tracked
          </div>
        </div>

        <div
          data-tone="info"
          data-testid="kpi-avg-latency"
          className="kpi-metric-card row-stagger-2 p-4 sm:p-5 border-r border-[var(--border-subtle)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">Avg test latency</span>
            <Gauge className="kpi-icon w-4 h-4 shrink-0" aria-hidden="true" />
          </div>
          <div className="kpi-value text-2xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
            <AnimatedCounter value={avgLatency} durationMs={700} />
            <span className="text-sm font-medium text-[var(--text-muted)] ml-1">ms</span>
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            <AnimatedCounter value={requestHistory.length} durationMs={560} /> logged requests
          </div>
        </div>

        <button
          type="button"
          data-tone="success"
          data-testid="kpi-gateway-domain"
          onClick={() => handleCopy('https://api.bssgroupbd.com')}
          title="Click to copy gateway domain URL"
          className="kpi-metric-card row-stagger-3 p-4 sm:p-5 text-left w-full group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-muted)]">Gateway domain</span>
            <Globe className="kpi-icon w-4 h-4 shrink-0" aria-hidden="true" />
          </div>
          <div className="kpi-value text-sm sm:text-base font-mono-tabular font-semibold text-[var(--text-primary)] mt-2.5 truncate max-w-full">
            api.bssgroupbd.com
          </div>
          <div className="flex items-center justify-between gap-1 text-xs mt-1">
            <span className="text-[var(--success)]">Multi-project router</span>
            <Copy
              className="w-3 h-3 text-[var(--text-muted)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0"
              aria-hidden="true"
            />
          </div>
        </button>
      </div>

      {/* Consolidated Endpoint Health Matrix */}
      <HealthMatrixPanel
        summary={matrixSummary}
        mode={executionMode}
        sweeping={matrixSweeping}
        progress={matrixProgress}
        onChangeMode={onChangeExecutionMode}
        onRunSweep={() => onRunHealthMatrix(activeMatrixProjects)}
        onClear={onClearHealthMatrix}
        onOpenProjectTests={onOpenProjectTests}
      />

      {/* Historical API Latency Chart */}
      <OverviewLatencyChart
        projects={accountScopedProjects}
        requestHistory={requestHistory}
        accountScopedIds={accountScopedIds}
      />

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="inline-flex rounded-lg p-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            role="group"
            aria-label="Filter projects"
          >
            {(['active', 'archived', 'all'] as const).map(f => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  filter === f
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          {cloudflareAccounts.length > 1 && (
            <select
              aria-label="Filter projects by Cloudflare account"
              data-testid="overview-account-filter"
              value={effectiveAccountFilter}
              onChange={e => setAccountFilter(e.target.value)}
              className="input-base rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="all">All CF accounts ({cloudflareAccounts.length})</option>
              {cloudflareAccounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {acc.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          Showing {visibleProjects.length} project{visibleProjects.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Project Cards Grid */}
      {visibleProjects.length ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
          {visibleProjects.map(p => {
            const errCount = errors.filter(e => e.projectId === p.id && e.status === 'open').length;
            const isSelected = p.id === activeProjectId;
            const safeGithub = sanitizeExternalUrl(p.githubUrl);
            const latencySummary = buildProjectLatencySeries(p.id, requestHistory);
            const linkedAccount = resolveProjectCloudflareAccount(p, cloudflareAccounts, defaultCloudflareAccountId);

            return (
              <article
                key={p.id}
                className={`surface-card rounded-xl p-5 flex flex-col gap-4 ${
                  isSelected ? 'ring-1 ring-[var(--accent)]/40' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
                      {p.name}
                    </h2>
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] mt-1">
                      <span className="font-mono-tabular text-[var(--text-secondary)]">{p.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className="font-medium"
                        style={{
                          color: p.archived
                            ? 'var(--text-muted)'
                            : p.env === 'prod'
                              ? 'var(--success)'
                              : 'var(--info)',
                        }}
                      >
                        {p.archived ? 'Archived' : p.env}
                      </span>
                      {isSelected && (
                        <span className="inline-flex items-center gap-2 whitespace-nowrap">
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[var(--accent-text)]">Active context</span>
                        </span>
                      )}
                      {linkedAccount && (
                        <span className="inline-flex items-center gap-2 whitespace-nowrap">
                          <span aria-hidden="true">·</span>
                          <span
                            className="font-medium text-[var(--text-secondary)]"
                            title={linkedAccount.gatewayUrl ? `Cloudflare: ${linkedAccount.gatewayUrl}` : undefined}
                          >
                            CF: {linkedAccount.label}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDuplicateProject(p)}
                      className="btn-ghost p-2 rounded-lg"
                      aria-label={`Duplicate ${p.name}`}
                      title="Duplicate project"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleArchive(p)}
                      className="btn-ghost p-2 rounded-lg"
                      aria-label={p.archived ? `Restore ${p.name}` : `Archive ${p.name}`}
                      title={p.archived ? 'Restore project' : 'Archive project'}
                    >
                      {p.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(p)}
                      className="btn-ghost p-2 rounded-lg hover:text-[var(--danger)]"
                      aria-label={`Delete ${p.name}`}
                      title="Delete project"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Endpoints — clean hairline rows instead of nested cards */}
                <div className="border-t border-b border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[var(--text-muted)]">Gateway URL</div>
                      <div className="font-mono-tabular text-[var(--text-primary)] truncate mt-0.5">
                        {p.gatewayUrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(p.gatewayUrl)}
                      className="btn-ghost p-1.5 rounded shrink-0"
                      aria-label={`Copy gateway URL for ${p.name}`}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {p.fallbackWorkerUrl && (
                    <div className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[var(--text-muted)]">Fallback worker</div>
                        <div className="font-mono-tabular text-[var(--text-secondary)] truncate mt-0.5">
                          {p.fallbackWorkerUrl}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(p.fallbackWorkerUrl)}
                        className="btn-ghost p-1.5 rounded shrink-0"
                        aria-label={`Copy fallback worker URL for ${p.name}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Unboxed status metadata line */}
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-2 flex-wrap tabular-nums">
                    <span
                      className="font-medium"
                      style={{
                        color: !p.lastStatus
                          ? 'var(--text-muted)'
                          : p.lastStatus >= 200 && p.lastStatus < 300
                            ? 'var(--success)'
                            : 'var(--warning)',
                      }}
                    >
                      {p.lastStatus ? `HTTP ${p.lastStatus} · ${p.lastLatencyMs ?? '—'}ms` : 'No ping yet'}
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">
                      /
                    </span>
                    <span
                      className="font-medium"
                      style={{ color: errCount > 0 ? 'var(--danger)' : 'var(--success)' }}
                    >
                      {errCount} open error{errCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  <span className="text-[var(--text-muted)] tabular-nums">
                    Last ping {fmtDateTime(p.lastPingAt)}
                  </span>
                </div>

                {/* Mini response-time latency & uptime sparkline */}
                <LatencySparkline projectId={p.id} summary={latencySummary} />

                {p.notes && (
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{p.notes}</p>
                )}

                <div className="mt-auto pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenTerminal(p.id)}
                      className="btn-primary rounded-lg px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      Open terminal
                    </button>
                    <button
                      type="button"
                      onClick={() => onTestHealth(p)}
                      className="btn-secondary rounded-lg px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      Test health
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditProject(p)}
                      className="btn-secondary rounded-lg px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  </div>
                  {safeGithub ? (
                    <a
                      href={safeGithub}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-ghost rounded-lg px-2.5 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      Repository
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onEditProject(p)}
                      className="btn-ghost rounded-lg px-2.5 py-2 text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      Link repo
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface-card rounded-xl p-10 text-center space-y-3">
          <FolderOpen className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <div className="font-semibold text-[var(--text-primary)]">No projects match this filter</div>
          <p className="text-sm text-[var(--text-secondary)]">
            Create a new project or switch the filter tab above.
          </p>
          <button
            type="button"
            onClick={onNewProject}
            className="btn-primary rounded-lg px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Create project
          </button>
        </div>
      )}

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={pendingDelete ? `Delete "${pendingDelete.name}"?` : 'Delete project'}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPendingDelete(null)}
              className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (pendingDelete) onDeleteProject(pendingDelete.id);
                setPendingDelete(null);
              }}
              className="btn-danger rounded-lg px-4 py-2 text-sm font-semibold"
            >
              Delete project
            </button>
          </>
        }
      >
        <p className="text-sm text-[var(--text-secondary)]">
          This removes the project card from BSSShell. Export a JSON backup first if you want to keep its configuration.
        </p>
      </Modal>
    </div>
  );
}
