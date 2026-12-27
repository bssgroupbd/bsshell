import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SuiteRunLatencyPoint, SuiteRunLatencySummary } from '../utils/webhookTests';
import { fmtDateTime } from '../utils/formatters';

interface SuiteLatencyChartProps {
  projectId: string;
  summary: SuiteRunLatencySummary;
}

interface TooltipPayloadItem {
  payload?: SuiteRunLatencyPoint;
}

function formatDeltaLabel(delta: number | null, suffix: string): string {
  if (delta === null) return 'baseline';
  if (delta === 0) return `0ms ${suffix}`;
  return `${delta > 0 ? '+' : ''}${delta}ms ${suffix}`;
}

function ChartTooltip({
  active,
  payload,
  avgMs,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  avgMs: number;
}) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const pt = payload[0].payload;
  const deltaColor =
    pt.deltaFromPrevMs === null || pt.deltaFromPrevMs === 0
      ? 'var(--text-muted)'
      : pt.deltaFromPrevMs < 0
        ? 'var(--success)'
        : 'var(--warning)';
  const avgDeltaColor =
    pt.deltaFromAvgMs === 0
      ? 'var(--text-muted)'
      : pt.deltaFromAvgMs < 0
        ? 'var(--success)'
        : 'var(--warning)';

  return (
    <div
      className="surface-card chart-tooltip-card rounded-xl px-3.5 py-2.5 text-xs pointer-events-none min-w-[208px] space-y-2"
      data-testid="suite-latency-tooltip"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: pt.allPassed ? '#10B981' : '#F43F5E' }}
            aria-hidden="true"
          />
          Run #{pt.runIndex}
        </span>
        <span className="font-mono-tabular text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
          {pt.mode}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono-tabular text-base font-bold text-[var(--text-primary)]">
          {pt.avgLatencyMs}
          <span className="text-[11px] font-medium text-[var(--text-muted)] ml-0.5">ms</span>
        </span>
        <span className="font-mono-tabular text-[11px] font-semibold" style={{ color: deltaColor }}>
          {formatDeltaLabel(pt.deltaFromPrevMs, 'vs prev')}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] tabular-nums">
          <span className="font-semibold" style={{ color: pt.allPassed ? 'var(--success)' : 'var(--danger)' }}>
            {pt.passed}/{pt.total} passed
            {pt.failed > 0 ? ` · ${pt.failed} failed` : ''}
          </span>
          <span className="font-mono-tabular text-[var(--text-muted)]">{pt.passRate}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{
              width: `${Math.max(0, Math.min(100, pt.passRate))}%`,
              backgroundColor: pt.allPassed ? '#10B981' : '#F43F5E',
            }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--border-subtle)] text-[10px] font-mono-tabular">
        <span style={{ color: avgDeltaColor }}>
          {pt.deltaFromAvgMs === 0
            ? `on avg (${avgMs}ms)`
            : `${pt.deltaFromAvgMs > 0 ? '+' : ''}${pt.deltaFromAvgMs}ms vs avg`}
        </span>
        <span className="text-[var(--text-muted)]">{fmtDateTime(pt.ranAt)}</span>
      </div>
    </div>
  );
}

export function SuiteLatencyChart({ projectId, summary }: SuiteLatencyChartProps) {
  const { points, latestMs, avgMs, minMs, maxMs, deltaMs } = summary;

  return (
    <section
      className="surface-card rounded-xl p-4 sm:p-5 space-y-3"
      data-testid={`suite-latency-chart-${projectId}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Suite latency trend</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
            {points.length > 0
              ? `Average test duration across ${points.length} suite run${points.length === 1 ? '' : 's'} (green = all pass, red = failures)`
              : 'Run the full test suite to record response-time trends over time'}
          </p>
        </div>

        {points.length > 0 && (
          <div className="flex items-center flex-wrap gap-3 text-xs tabular-nums font-mono-tabular">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="inline-block w-3 border-t border-dashed border-[var(--text-muted)]"
              />
              Avg <strong className="text-[var(--text-primary)]">{avgMs}ms</strong>
            </span>
            <span className="text-[var(--text-muted)]">
              Range{' '}
              <strong className="text-[var(--text-primary)]">
                {minMs}–{maxMs}ms
              </strong>
            </span>
            {points.length > 1 && (
              <span
                className="inline-flex items-center gap-1 font-semibold"
                style={{
                  color:
                    deltaMs < 0 ? 'var(--success)' : deltaMs > 0 ? 'var(--warning)' : 'var(--text-muted)',
                }}
              >
                {deltaMs < 0 ? (
                  <TrendingDown className="w-3.5 h-3.5" />
                ) : deltaMs > 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <Minus className="w-3.5 h-3.5" />
                )}
                {deltaMs > 0 ? `+${deltaMs}ms` : `${deltaMs}ms`}
              </span>
            )}
            <span className="text-[var(--text-muted)]">
              Latest <strong className="text-[var(--text-primary)]">{latestMs}ms</strong>
            </span>
          </div>
        )}
      </div>

      {points.length > 0 ? (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={180}>
            <LineChart data={points} margin={{ top: 10, right: 16, left: 6, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                axisLine={{ stroke: 'var(--border-subtle)' }}
                tickLine={false}
              />
              <YAxis
                unit="ms"
                domain={[0, 'dataMax + 35']}
                allowDecimals={false}
                tickCount={5}
                tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                axisLine={false}
                tickLine={false}
                width={58}
              />
              {points.length > 1 && (
                <ReferenceLine
                  y={avgMs}
                  stroke="var(--text-muted)"
                  strokeOpacity={0.5}
                  strokeDasharray="4 4"
                />
              )}
              <Tooltip
                content={<ChartTooltip avgMs={avgMs} />}
                cursor={{ stroke: 'var(--accent)', strokeOpacity: 0.4, strokeDasharray: '4 4', strokeWidth: 1.5 }}
                wrapperStyle={{ outline: 'none', zIndex: 20 }}
              />
              <Line
                type="monotone"
                dataKey="avgLatencyMs"
                stroke="var(--accent)"
                strokeWidth={2.25}
                isAnimationActive={false}
                dot={props => {
                  const { cx, cy, payload, index } = props;
                  if (cx == null || cy == null) return <g key={`empty-${index}`} />;
                  const color = payload?.allPassed ? '#10B981' : '#F43F5E';
                  return (
                    <circle
                      key={`run-dot-${index}`}
                      cx={cx}
                      cy={cy}
                      r={4.5}
                      fill={color}
                      stroke="var(--bg-surface)"
                      strokeWidth={1.75}
                    />
                  );
                }}
                activeDot={props => {
                  const { cx, cy, payload, index } = props;
                  if (cx == null || cy == null) return <g key={`active-empty-${index}`} />;
                  const color = payload?.allPassed ? '#10B981' : '#F43F5E';
                  return (
                    <g key={`active-dot-${index}`}>
                      <circle cx={cx} cy={cy} r={10} fill={color} fillOpacity={0.18} />
                      <circle cx={cx} cy={cy} r={5.5} fill={color} stroke="var(--bg-surface)" strokeWidth={2} />
                    </g>
                  );
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-32 rounded-lg bg-[var(--bg-elevated)] border border-dashed border-[var(--border-strong)] flex items-center justify-center text-xs text-[var(--text-muted)] px-4 text-center">
          No suite runs logged for this project yet. Click &ldquo;Run all tests&rdquo; to plot latency trends.
        </div>
      )}
    </section>
  );
}
