import { useState } from 'react';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Project, RequestRecord } from '../types';
import { fmtDateTime } from '../utils/formatters';
import {
  buildHistoricalLatencySeries,
  formatShortEndpoint,
  type HistoricalLatencyPoint,
  type LatencyHistoryTone,
} from '../utils/latencyHistory';

interface OverviewLatencyChartProps {
  projects: Project[];
  requestHistory: RequestRecord[];
  accountScopedIds?: Set<string>;
}

const TONE_COLORS: Record<LatencyHistoryTone, string> = {
  ok: '#10B981',
  warn: '#F59E0B',
  error: '#F43F5E',
};

function LatencyTooltip({
  active,
  payload,
  avgMs,
}: {
  active?: boolean;
  payload?: Array<{ payload?: HistoricalLatencyPoint }>;
  avgMs: number;
}) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const pt = payload[0].payload;
  const color = TONE_COLORS[pt.tone];
  const deltaFromAvg = pt.latencyMs - avgMs;

  return (
    <div
      className="surface-card chart-tooltip-card rounded-xl px-3.5 py-2.5 text-xs pointer-events-none min-w-[220px] space-y-2"
      data-testid="overview-latency-tooltip"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] truncate">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
          <span className="truncate">{pt.projectName}</span>
        </span>
        <span className="font-mono-tabular text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)] shrink-0">
          {pt.mode}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono-tabular text-base font-bold text-[var(--text-primary)]">
          {pt.latencyMs}
          <span className="text-[11px] font-medium text-[var(--text-muted)] ml-0.5">ms</span>
        </span>
        <span className="font-mono-tabular text-[11px] font-semibold" style={{ color }}>
          {pt.method} {pt.status === 0 ? 'ERR' : pt.status}
        </span>
      </div>

      <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)] truncate">
        {formatShortEndpoint(pt.url)}
      </div>

      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--border-subtle)] text-[10px] font-mono-tabular">
        <span
          style={{
            color:
              deltaFromAvg === 0 ? 'var(--text-muted)' : deltaFromAvg < 0 ? 'var(--success)' : 'var(--warning)',
          }}
        >
          {deltaFromAvg === 0 ? `on avg (${avgMs}ms)` : `${deltaFromAvg > 0 ? '+' : ''}${deltaFromAvg}ms vs avg`}
        </span>
        <span className="text-[var(--text-muted)]">{fmtDateTime(pt.ts)}</span>
      </div>
    </div>
  );
}

export function OverviewLatencyChart({
  projects,
  requestHistory,
  accountScopedIds,
}: OverviewLatencyChartProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [windowSize, setWindowSize] = useState<16 | 40 | 'all'>(16);

  const effectiveProjectId =
    selectedProjectId !== 'all' && projects.some(p => p.id === selectedProjectId) ? selectedProjectId : 'all';

  const summary = buildHistoricalLatencySeries(requestHistory, projects, {
    projectId: effectiveProjectId,
    allowedProjectIds: accountScopedIds,
    limit: windowSize,
  });

  const { points, avgMs, p95Ms, minMs, maxMs, successRate, latestMs, deltaMs } = summary;
  const yMax = Math.max(100, Math.ceil((maxMs + 35) / 50) * 50);

  return (
    <section
      className="surface-card rounded-xl p-4 sm:p-5 space-y-3 min-w-0"
      data-testid="overview-latency-chart"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Historical API latency</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
            {points.length > 0
              ? `Response times across ${points.length} logged request${points.length === 1 ? '' : 's'} (green = 2xx/3xx, amber = 4xx, red = 5xx/network)`
              : 'Send a health ping, matrix sweep, or webhook test to track latency over time'}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <select
            aria-label="Filter latency chart by project"
            data-testid="overview-latency-project-filter"
            value={effectiveProjectId}
            onChange={e => setSelectedProjectId(e.target.value)}
            className="input-base rounded-lg px-2.5 py-1 text-xs font-medium shrink-0"
          >
            <option value="all">All projects ({projects.length})</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div
            className="inline-flex rounded-lg p-0.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            role="group"
            aria-label="Latency chart sample window"
          >
            {(
              [
                [16, '16'],
                [40, '40'],
                ['all', 'All'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={String(val)}
                type="button"
                aria-pressed={windowSize === val}
                data-testid={`overview-latency-window-${val}`}
                onClick={() => setWindowSize(val)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium font-mono-tabular transition-colors whitespace-nowrap ${
                  windowSize === val
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {points.length > 0 && (
        <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs tabular-nums font-mono-tabular">
          <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
            <span className="inline-block w-3 border-t border-dashed border-[var(--text-muted)]" aria-hidden="true" />
            Avg <strong className="text-[var(--text-primary)]">{avgMs}ms</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
            <span className="inline-block w-3 border-t border-dashed" style={{ borderColor: TONE_COLORS.warn }} aria-hidden="true" />
            P95 <strong className="text-[var(--text-primary)]">{p95Ms}ms</strong>
          </span>
          <span className="text-[var(--text-muted)]">
            Range{' '}
            <strong className="text-[var(--text-primary)]">
              {minMs}–{maxMs}ms
            </strong>
          </span>
          <span className="text-[var(--text-muted)]">
            Success{' '}
            <strong
              style={{
                color:
                  successRate === 100
                    ? 'var(--success)'
                    : (successRate ?? 0) >= 80
                      ? 'var(--warning)'
                      : 'var(--danger)',
              }}
            >
              {successRate ?? 0}%
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
            Latest <strong className="text-[var(--text-primary)]">{latestMs}ms</strong>
            {points.length > 1 && (
              <span
                className="inline-flex items-center gap-0.5 font-semibold"
                style={{
                  color:
                    deltaMs < 0 ? 'var(--success)' : deltaMs > 0 ? 'var(--warning)' : 'var(--text-muted)',
                }}
              >
                {deltaMs < 0 ? (
                  <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
                ) : deltaMs > 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {deltaMs > 0 ? `+${deltaMs}ms` : `${deltaMs}ms`}
              </span>
            )}
          </span>
        </div>
      )}

      {points.length > 0 ? (
        <div className="h-56 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
            <AreaChart data={points} margin={{ top: 10, right: 16, left: 4, bottom: 2 }}>
              <defs>
                <linearGradient id="overview-latency-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.26} />
                  <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
              <XAxis
                dataKey="label"
                minTickGap={24}
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              <YAxis
                unit="ms"
                domain={[0, yMax]}
                allowDecimals={false}
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              {points.length > 1 && (
                <ReferenceLine
                  y={avgMs}
                  stroke="var(--text-muted)"
                  strokeOpacity={0.55}
                  strokeDasharray="4 4"
                />
              )}
              {points.length >= 4 && p95Ms > avgMs && (
                <ReferenceLine
                  y={p95Ms}
                  stroke={TONE_COLORS.warn}
                  strokeOpacity={0.6}
                  strokeDasharray="3 3"
                />
              )}
              <Tooltip
                content={<LatencyTooltip avgMs={avgMs} />}
                cursor={{ stroke: 'var(--accent)', strokeOpacity: 0.4, strokeDasharray: '4 4', strokeWidth: 1.5 }}
                wrapperStyle={{ outline: 'none', zIndex: 20 }}
              />
              <Area
                type="monotone"
                dataKey="latencyMs"
                stroke="var(--accent)"
                strokeWidth={2.25}
                fill="url(#overview-latency-grad)"
                isAnimationActive={false}
                dot={props => {
                  const { cx, cy, payload, index } = props;
                  if (cx == null || cy == null || !payload) return <g key={`empty-${index}`} />;
                  const color = TONE_COLORS[payload.tone as LatencyHistoryTone];
                  return (
                    <circle
                      key={`lat-dot-${index}`}
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill={color}
                      stroke="var(--bg-surface)"
                      strokeWidth={1.75}
                    />
                  );
                }}
                activeDot={props => {
                  const { cx, cy, payload, index } = props;
                  if (cx == null || cy == null || !payload) return <g key={`aempty-${index}`} />;
                  const color = TONE_COLORS[payload.tone as LatencyHistoryTone];
                  return (
                    <g key={`lat-adot-${index}`}>
                      <circle cx={cx} cy={cy} r={9} fill={color} fillOpacity={0.18} />
                      <circle cx={cx} cy={cy} r={5} fill={color} stroke="var(--bg-surface)" strokeWidth={2} />
                    </g>
                  );
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-32 rounded-lg bg-[var(--bg-elevated)] border border-dashed border-[var(--border-strong)] flex items-center justify-center text-xs text-[var(--text-muted)] px-4 text-center">
          No logged requests match this project filter yet. Click &ldquo;Test all endpoints&rdquo; to populate historical latency data.
        </div>
      )}
    </section>
  );
}
