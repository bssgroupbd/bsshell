import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Loader2,
  Minus,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  HEALTH_MATRIX_COLUMNS,
  type HealthCellTone,
  type HealthMatrixCellResult,
  type HealthMatrixSummary,
  type HealthRowStatus,
} from '../utils/healthMatrix';
import { fmtTime } from '../utils/formatters';

interface HealthMatrixPanelProps {
  summary: HealthMatrixSummary;
  mode: 'SIM' | 'PROXY' | 'LIVE';
  sweeping: boolean;
  progress: { done: number; total: number };
  onChangeMode: (mode: 'SIM' | 'PROXY' | 'LIVE') => void;
  onRunSweep: () => void;
  onClear: () => void;
  onOpenProjectTests: (projectId: string) => void;
}

function getRowStatusBadge(status: HealthRowStatus) {
  if (status === 'running') {
    return {
      label: 'Testing',
      color: 'var(--info)',
      bg: 'var(--info-soft)',
      Icon: Loader2,
      spin: true,
    };
  }
  if (status === 'healthy') {
    return {
      label: 'Healthy',
      color: 'var(--success)',
      bg: 'var(--success-soft)',
      Icon: CheckCircle2,
      spin: false,
    };
  }
  if (status === 'degraded') {
    return {
      label: 'Degraded',
      color: 'var(--warning)',
      bg: 'var(--warning-soft)',
      Icon: AlertTriangle,
      spin: false,
    };
  }
  if (status === 'down') {
    return {
      label: 'Down',
      color: 'var(--danger)',
      bg: 'var(--danger-soft)',
      Icon: XCircle,
      spin: false,
    };
  }
  return {
    label: 'Ready',
    color: 'var(--text-muted)',
    bg: 'var(--bg-elevated)',
    Icon: CircleDashed,
    spin: false,
  };
}

function renderCell(cell: HealthMatrixCellResult) {
  const toneMeta: Record<HealthCellTone, { color: string; bg: string; label: string }> = {
    pass: {
      color: 'var(--success)',
      bg: 'var(--success-soft)',
      label: cell.status !== null ? String(cell.status) : 'OK',
    },
    warn: {
      color: 'var(--warning)',
      bg: 'var(--warning-soft)',
      label: cell.status !== null ? String(cell.status) : 'WARN',
    },
    error: {
      color: 'var(--danger)',
      bg: 'var(--danger-soft)',
      label: cell.status === 0 ? 'ERR' : cell.status !== null ? String(cell.status) : 'FAIL',
    },
    running: {
      color: 'var(--info)',
      bg: 'var(--info-soft)',
      label: '…',
    },
    skipped: {
      color: 'var(--text-muted)',
      bg: 'transparent',
      label: '—',
    },
    idle: {
      color: 'var(--text-muted)',
      bg: 'transparent',
      label: 'Idle',
    },
  };

  const meta = toneMeta[cell.tone];
  const tooltip = [
    `${cell.key.toUpperCase()}: ${cell.detail}`,
    cell.url ? `URL: ${cell.url}` : '',
    cell.mode ? `Mode: ${cell.mode}` : '',
    cell.ranAt ? `Checked: ${fmtTime(cell.ranAt)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (cell.tone === 'skipped') {
    return (
      <span
        title={tooltip}
        className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[var(--text-muted)]"
      >
        <Minus className="w-3 h-3 opacity-60" aria-hidden="true" />
        <span className="sr-only">Not configured</span>
      </span>
    );
  }

  if (cell.tone === 'idle') {
    return (
      <span
        title={tooltip}
        className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]"
      >
        <CircleDashed className="w-3 h-3 opacity-60" aria-hidden="true" />
        <span>Idle</span>
      </span>
    );
  }

  return (
    <span
      title={tooltip}
      data-tone={cell.tone}
      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-mono-tabular font-semibold whitespace-nowrap border border-transparent"
      style={{ color: meta.color, backgroundColor: meta.bg }}
    >
      {cell.tone === 'running' ? (
        <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
      ) : cell.tone === 'pass' ? (
        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : cell.tone === 'warn' ? (
        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
      )}
      <span>{meta.label}</span>
      {cell.latencyMs !== null && (
        <span className="opacity-80 font-normal">{cell.latencyMs}ms</span>
      )}
    </span>
  );
}

export function HealthMatrixPanel({
  summary,
  mode,
  sweeping,
  progress,
  onChangeMode,
  onRunSweep,
  onClear,
  onOpenProjectTests,
}: HealthMatrixPanelProps) {
  const {
    rows,
    healthyProjects,
    degradedProjects,
    downProjects,
    totalConfiguredProbes,
    totalExecutedProbes,
    passRate,
    avgLatencyMs,
    lastSweepAt,
  } = summary;

  const progressPct =
    sweeping && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <section
      className="surface-card rounded-xl overflow-hidden"
      data-testid="health-matrix-panel"
    >
      {/* Sweep progress hairline */}
      {sweeping && (
        <div className="h-0.5 w-full bg-[var(--bg-elevated)] overflow-hidden" aria-hidden="true">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-200"
            style={{ width: `${Math.max(8, progressPct)}%` }}
          />
        </div>
      )}

      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] inline-flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            Consolidated health matrix
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
            {sweeping
              ? `Testing endpoints… ${progress.done}/${progress.total} probes completed`
              : `${rows.length} active project${rows.length === 1 ? '' : 's'} · ${totalConfiguredProbes} configured endpoints${
                  lastSweepAt ? ` · Last sweep ${fmtTime(lastSweepAt)}` : ''
                }`}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <div
            className="inline-flex rounded-lg p-0.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            role="group"
            aria-label="Health matrix execution mode"
          >
            {(
              [
                ['SIM', 'Sim'],
                ['PROXY', 'Proxy'],
                ['LIVE', 'Live'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                disabled={sweeping}
                aria-pressed={mode === m}
                onClick={() => onChangeMode(m)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  mode === m
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {totalExecutedProbes > 0 && (
            <button
              type="button"
              disabled={sweeping}
              onClick={onClear}
              className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-secondary)] inline-flex items-center gap-1 whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Clear
            </button>
          )}

          <button
            type="button"
            disabled={sweeping || rows.length === 0}
            data-testid="matrix-rerun-btn"
            onClick={onRunSweep}
            className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {sweeping ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {sweeping ? 'Testing…' : totalExecutedProbes > 0 ? 'Re-run matrix' : 'Run matrix'}
          </button>
        </div>
      </div>

      {/* Summary Metrics Strip */}
      <div className="px-4 sm:px-5 py-2.5 bg-[var(--bg-elevated)]/45 border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--success)' }} aria-hidden="true" />
          Healthy <strong className="text-[var(--text-primary)] font-mono-tabular">{healthyProjects}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--warning)' }} aria-hidden="true" />
          Degraded <strong className="text-[var(--text-primary)] font-mono-tabular">{degradedProjects}</strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--danger)' }} aria-hidden="true" />
          Down <strong className="text-[var(--text-primary)] font-mono-tabular">{downProjects}</strong>
        </span>
        <span className="text-[var(--text-muted)] ml-auto sm:ml-0">
          Pass rate{' '}
          <strong
            className="font-mono-tabular"
            style={{
              color:
                passRate === null
                  ? 'var(--text-muted)'
                  : passRate === 100
                    ? 'var(--success)'
                    : passRate >= 60
                      ? 'var(--warning)'
                      : 'var(--danger)',
            }}
          >
            {passRate === null ? '—' : `${passRate}%`}
          </strong>
        </span>
        <span className="text-[var(--text-muted)]">
          Avg latency{' '}
          <strong className="text-[var(--text-primary)] font-mono-tabular">
            {avgLatencyMs === null ? '—' : `${avgLatencyMs}ms`}
          </strong>
        </span>
      </div>

      {/* Matrix Grid */}
      {rows.length > 0 ? (
        <>
          {/* Mobile stacked matrix cards (< 768px) — zero horizontal overflow */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)]" data-testid="health-matrix-mobile-list">
            {rows.map(row => {
              const badge = getRowStatusBadge(row.status);
              const BadgeIcon = badge.Icon;
              return (
                <div key={row.projectId} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenProjectTests(row.projectId)}
                      className="text-left min-w-0"
                    >
                      <div className="font-semibold text-sm text-[var(--text-primary)] truncate">
                        {row.projectName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        {row.projectSlug}
                        {row.avgLatencyMs !== null ? ` · avg ${row.avgLatencyMs}ms` : ''}
                        {row.executed > 0 ? ` · ${row.passed}/${row.executed} ok` : ''}
                      </div>
                    </button>
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
                      style={{ color: badge.color, backgroundColor: badge.bg }}
                    >
                      <BadgeIcon
                        className={`w-3 h-3 ${badge.spin ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      {badge.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {HEALTH_MATRIX_COLUMNS.map(col => (
                      <div
                        key={col.key}
                        className="rounded-lg bg-[var(--bg-elevated)]/55 px-2.5 py-2 flex flex-col items-start gap-1 min-w-0"
                      >
                        <span className="text-[10px] font-medium text-[var(--text-muted)] uppercase tracking-wide">
                          {col.label}
                        </span>
                        <div className="min-w-0 max-w-full">{renderCell(row.cells[col.key])}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop matrix table (>= 768px) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="bg-[var(--bg-elevated)]/60 text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-4 sm:px-5 py-2.5 font-semibold">Project</th>
                  {HEALTH_MATRIX_COLUMNS.map(col => (
                    <th key={col.key} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                      <div>{col.label}</div>
                      <div className="text-[10px] font-normal text-[var(--text-muted)]">{col.hint}</div>
                    </th>
                  ))}
                  <th className="px-4 sm:px-5 py-2.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rows.map(row => {
                  const badge = getRowStatusBadge(row.status);
                  const BadgeIcon = badge.Icon;
                  return (
                    <tr
                      key={row.projectId}
                      data-testid={`health-matrix-row-${row.projectSlug}`}
                      data-status={row.status}
                      className="hover:bg-[var(--bg-elevated)]/40 transition-colors"
                    >
                      <td className="px-4 sm:px-5 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenProjectTests(row.projectId)}
                          className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
                          title="Open Webhook tests for this project"
                        >
                          <div className="font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors">
                            {row.projectName}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                            {row.projectSlug}
                            {row.avgLatencyMs !== null ? ` · avg ${row.avgLatencyMs}ms` : ''}
                          </div>
                        </button>
                      </td>
                      {HEALTH_MATRIX_COLUMNS.map(col => (
                        <td key={col.key} className="px-3 py-3">
                          {renderCell(row.cells[col.key])}
                        </td>
                      ))}
                      <td className="px-4 sm:px-5 py-3 text-right whitespace-nowrap">
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{ color: badge.color, backgroundColor: badge.bg }}
                        >
                          <BadgeIcon
                            className={`w-3 h-3 ${badge.spin ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          {badge.label}
                        </span>
                        {row.executed > 0 && (
                          <div className="text-[10px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                            {row.passed}/{row.executed} ok
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="px-5 py-8 text-center text-xs text-[var(--text-muted)]">
          No active projects to test. Restore an archived project or create a new project first.
        </div>
      )}
    </section>
  );
}
