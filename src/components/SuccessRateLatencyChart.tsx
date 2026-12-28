import { useEffect, useState } from 'react';
import { BarChart3, Crosshair } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type {
  LatencyBucketStat,
  SuccessVsLatencyPoint,
  SuccessVsLatencySummary,
} from '../utils/webhookTests';
import { fmtDateTime } from '../utils/formatters';

type ChartViewMode = 'scatter' | 'buckets';
type DataScope = 'runs' | 'assertions';

interface SuccessRateLatencyChartProps {
  projectId: string;
  runsSummary: SuccessVsLatencySummary;
  resultsSummary: SuccessVsLatencySummary;
}

const TONE_COLORS: Record<SuccessVsLatencyPoint['tone'], string> = {
  pass: '#10B981',
  partial: '#F59E0B',
  fail: '#F43F5E',
};

function ScatterTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SuccessVsLatencyPoint }>;
}) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const pt = payload[0].payload;
  const color = TONE_COLORS[pt.tone];

  return (
    <div
      className="surface-card chart-tooltip-card rounded-xl px-3.5 py-2.5 text-xs pointer-events-none min-w-[216px] space-y-2"
      data-testid="success-latency-scatter-tooltip"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] truncate">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
          <span className="truncate">{pt.label}</span>
        </span>
        <span className="font-mono-tabular text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)] shrink-0">
          {pt.mode}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono-tabular text-base font-bold" style={{ color }}>
          {pt.successRate}%
          <span className="text-[11px] font-medium text-[var(--text-muted)] ml-1">success</span>
        </span>
        <span className="font-mono-tabular text-xs font-semibold text-[var(--text-primary)]">{pt.latencyMs}ms</span>
      </div>

      <div className="space-y-1">
        <div className="text-[11px] text-[var(--text-secondary)] leading-snug">{pt.detail}</div>
        <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{ width: `${Math.max(0, Math.min(100, pt.successRate))}%`, backgroundColor: color }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--border-subtle)] text-[10px] font-mono-tabular text-[var(--text-muted)]">
        <span>
          {pt.passed}/{pt.total} passed{pt.failed > 0 ? ` · ${pt.failed} failed` : ''}
        </span>
        <span>{fmtDateTime(pt.ranAt)}</span>
      </div>
    </div>
  );
}

function BucketTooltip({
  active,
  payload,
  unitLabel,
}: {
  active?: boolean;
  payload?: Array<{ payload?: LatencyBucketStat }>;
  unitLabel: string;
}) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const bucket = payload[0].payload;
  const rateColor =
    bucket.successRate === null
      ? 'var(--text-muted)'
      : bucket.successRate === 100
        ? '#10B981'
        : bucket.successRate >= 60
          ? '#F59E0B'
          : '#F43F5E';

  return (
    <div
      className="surface-card chart-tooltip-card rounded-xl px-3.5 py-2.5 text-xs pointer-events-none min-w-[196px] space-y-2"
      data-testid="success-latency-bucket-tooltip"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">{bucket.label}</span>
        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
          {bucket.count} {unitLabel}
        </span>
      </div>

      {bucket.count > 0 ? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-mono-tabular text-base font-bold" style={{ color: rateColor }}>
              {bucket.successRate ?? 0}%
            </span>
            <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
              {bucket.passed}/{bucket.totalChecks} checks ok
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(0, Math.min(100, bucket.successRate ?? 0))}%`,
                backgroundColor: rateColor,
              }}
            />
          </div>
        </>
      ) : (
        <div className="text-[11px] text-[var(--text-muted)]">No samples recorded in this latency band.</div>
      )}
    </div>
  );
}

export function SuccessRateLatencyChart({
  projectId,
  runsSummary,
  resultsSummary,
}: SuccessRateLatencyChartProps) {
  const [viewMode, setViewMode] = useState<ChartViewMode>('scatter');
  const [scope, setScope] = useState<DataScope>(runsSummary.points.length > 0 ? 'runs' : 'assertions');

  // Keep scope sensible when switching projects or after clearing results
  useEffect(() => {
    if (scope === 'runs' && runsSummary.points.length === 0 && resultsSummary.points.length > 0) {
      setScope('assertions');
    } else if (scope === 'assertions' && resultsSummary.points.length === 0 && runsSummary.points.length > 0) {
      setScope('runs');
    }
  }, [projectId, scope, runsSummary.points.length, resultsSummary.points.length]);

  const activeSummary = scope === 'runs' ? runsSummary : resultsSummary;
  const { points, buckets, avgLatencyMs, overallSuccessRate, passAvgLatencyMs, failAvgLatencyMs, minLatencyMs, maxLatencyMs } =
    activeSummary;
  const unitLabel = scope === 'runs' ? 'runs' : 'tests';

  const xMin = points.length ? Math.max(0, Math.floor((minLatencyMs - 25) / 20) * 20) : 0;
  const xMax = points.length ? Math.max(xMin + 60, Math.ceil((maxLatencyMs + 25) / 20) * 20) : 300;
  const maxBucketCount = Math.max(1, ...buckets.map(b => b.count));
  const countAxisMax = Math.max(2, maxBucketCount + 1);
  const countTicks =
    countAxisMax <= 6
      ? Array.from({ length: countAxisMax + 1 }, (_, i) => i)
      : undefined;
  const hasFullFail = points.some(p => p.tone === 'fail');
  const nonPassDotColor = hasFullFail ? TONE_COLORS.fail : TONE_COLORS.partial;
  const nonPassLabel = hasFullFail ? 'Fail/partial avg' : 'Partial avg';
  const hasBothScopes = runsSummary.points.length > 0 && resultsSummary.points.length > 0;

  return (
    <section
      className="surface-card rounded-xl p-4 sm:p-5 space-y-3"
      data-testid={`success-latency-chart-${projectId}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Success rate vs. latency distribution
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
            {points.length > 0
              ? viewMode === 'scatter'
                ? `Plots ${points.length} ${scope === 'runs' ? 'suite run' : 'evaluated test'}${points.length === 1 ? '' : 's'} by response time and pass rate`
                : `Groups ${points.length} ${unitLabel} into latency bands with success-rate overlay`
              : 'Execute tests or run the full suite to inspect success rate versus latency'}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          {hasBothScopes && (
            <div
              className="inline-flex rounded-lg p-0.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              role="group"
              aria-label="Distribution data source"
            >
              {(
                [
                  ['runs', 'Suite runs'],
                  ['assertions', 'Assertions'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={scope === val}
                  data-testid={`dist-scope-${val}`}
                  onClick={() => setScope(val)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    scope === val
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div
            className="inline-flex rounded-lg p-0.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            role="group"
            aria-label="Distribution chart view mode"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'scatter'}
              data-testid="dist-view-scatter"
              onClick={() => setViewMode('scatter')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                viewMode === 'scatter'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Crosshair className="w-3 h-3" aria-hidden="true" />
              Scatter
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'buckets'}
              data-testid="dist-view-buckets"
              onClick={() => setViewMode('buckets')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                viewMode === 'buckets'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BarChart3 className="w-3 h-3" aria-hidden="true" />
              Buckets
            </button>
          </div>
        </div>
      </div>

      {points.length > 0 && (
        <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs tabular-nums font-mono-tabular">
          <span className="text-[var(--text-muted)]">
            Success{' '}
            <strong
              style={{
                color:
                  overallSuccessRate === 100
                    ? 'var(--success)'
                    : (overallSuccessRate ?? 0) >= 60
                      ? 'var(--warning)'
                      : 'var(--danger)',
              }}
            >
              {overallSuccessRate ?? 0}%
            </strong>
          </span>
          <span className="text-[var(--text-muted)]">
            Avg latency <strong className="text-[var(--text-primary)]">{avgLatencyMs}ms</strong>
          </span>
          {passAvgLatencyMs !== null && (
            <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TONE_COLORS.pass }} aria-hidden="true" />
              Pass avg <strong className="text-[var(--text-primary)]">{passAvgLatencyMs}ms</strong>
            </span>
          )}
          {failAvgLatencyMs !== null && (
            <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: nonPassDotColor }} aria-hidden="true" />
              {nonPassLabel} <strong className="text-[var(--text-primary)]">{failAvgLatencyMs}ms</strong>
            </span>
          )}
        </div>
      )}

      {points.length > 0 ? (
        <div className="h-56 w-full min-w-0">
          {viewMode === 'scatter' ? (
            <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
              <ScatterChart margin={{ top: 12, right: 20, left: 6, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis
                  type="number"
                  dataKey="latencyMs"
                  name="Latency"
                  unit="ms"
                  domain={[xMin, xMax]}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  axisLine={{ stroke: 'var(--border-subtle)' }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="successRate"
                  name="Success rate"
                  unit="%"
                  domain={[0, 108]}
                  ticks={[0, 25, 50, 75, 100]}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <ZAxis type="number" dataKey="total" range={[90, 220]} />
                <ReferenceLine
                  x={avgLatencyMs}
                  stroke="var(--text-muted)"
                  strokeOpacity={0.5}
                  strokeDasharray="4 4"
                />
                {overallSuccessRate !== null && (
                  <ReferenceLine
                    y={overallSuccessRate}
                    stroke="var(--accent)"
                    strokeOpacity={0.4}
                    strokeDasharray="4 4"
                  />
                )}
                <Tooltip
                  cursor={{ stroke: 'var(--accent)', strokeOpacity: 0.35, strokeDasharray: '3 3' }}
                  content={<ScatterTooltip />}
                  wrapperStyle={{ outline: 'none', zIndex: 20 }}
                />
                <Scatter
                  data={points}
                  isAnimationActive={false}
                  shape={(props: unknown) => {
                    const p = props as { cx?: number; cy?: number; payload?: SuccessVsLatencyPoint };
                    if (p.cx == null || p.cy == null || !p.payload) return <g />;
                    const color = TONE_COLORS[p.payload.tone];
                    return (
                      <g>
                        <circle cx={p.cx} cy={p.cy} r={10} fill={color} fillOpacity={0.14} />
                        <circle
                          cx={p.cx}
                          cy={p.cy}
                          r={6}
                          fill={color}
                          stroke="var(--bg-surface)"
                          strokeWidth={2}
                        />
                      </g>
                    );
                  }}
                >
                  {points.map(pt => (
                    <Cell key={pt.id} fill={TONE_COLORS[pt.tone]} />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
              <ComposedChart data={buckets} margin={{ top: 12, right: 14, left: 4, bottom: 6 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
                <XAxis
                  dataKey="label"
                  interval={0}
                  tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                  axisLine={{ stroke: 'var(--border-subtle)' }}
                  tickLine={false}
                  tickFormatter={(val: string) => (val.length > 7 ? val.replace('ms', '') : val)}
                />
                <YAxis
                  yAxisId="count"
                  allowDecimals={false}
                  domain={[0, countAxisMax]}
                  ticks={countTicks}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                  width={32}
                />
                <YAxis
                  yAxisId="rate"
                  orientation="right"
                  unit="%"
                  domain={[0, 108]}
                  ticks={[0, 25, 50, 75, 100]}
                  tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <Tooltip
                  content={<BucketTooltip unitLabel={unitLabel} />}
                  cursor={{ fill: 'var(--bg-elevated)', opacity: 0.45 }}
                  wrapperStyle={{ outline: 'none', zIndex: 20 }}
                />
                <Bar yAxisId="count" dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                  {buckets.map(b => (
                    <Cell
                      key={b.id}
                      fill={
                        b.count === 0
                          ? 'var(--border-subtle)'
                          : b.successRate === 100
                            ? '#10B981'
                            : (b.successRate ?? 0) >= 60
                              ? '#F59E0B'
                              : '#F43F5E'
                      }
                      fillOpacity={b.count === 0 ? 0.35 : 0.78}
                    />
                  ))}
                </Bar>
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="successRate"
                  stroke="var(--accent)"
                  strokeWidth={2.25}
                  connectNulls
                  isAnimationActive={false}
                  dot={{ r: 4.5, fill: 'var(--accent)', stroke: 'var(--bg-surface)', strokeWidth: 1.75 }}
                  activeDot={{ r: 6, fill: 'var(--accent)', stroke: 'var(--bg-surface)', strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      ) : (
        <div className="h-32 rounded-lg bg-[var(--bg-elevated)] border border-dashed border-[var(--border-strong)] flex items-center justify-center text-xs text-[var(--text-muted)] px-4 text-center">
          No webhook runs or test results logged for this project yet. Click &ldquo;Run all tests&rdquo; to plot success rate vs. latency.
        </div>
      )}

      {points.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TONE_COLORS.pass }} aria-hidden="true" />
              100% pass
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TONE_COLORS.partial }} aria-hidden="true" />
              Partial (1–99%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: TONE_COLORS.fail }} aria-hidden="true" />
              Failed (0%)
            </span>
            {viewMode === 'buckets' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 border-t-2 border-[var(--accent)]" aria-hidden="true" />
                Success rate (%)
              </span>
            )}
          </div>
          <span className="font-mono-tabular">
            {viewMode === 'scatter'
              ? `Dashed lines: avg latency (${avgLatencyMs}ms) & overall rate (${overallSuccessRate ?? 0}%)`
              : `Bars = ${unitLabel} count · Line = bucket success rate`}
          </span>
        </div>
      )}
    </section>
  );
}
