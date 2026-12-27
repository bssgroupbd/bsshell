import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { ProjectLatencySummary } from '../utils/webhookTests';

interface LatencySparklineProps {
  projectId: string;
  summary: ProjectLatencySummary;
}

interface TooltipPayloadItem {
  payload?: {
    label: string;
    latencyMs: number;
    status: number;
    ok: boolean;
  };
}

function SparkTooltip({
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
  const delta = pt.latencyMs - avgMs;
  const deltaColor = delta === 0 ? 'var(--text-muted)' : delta < 0 ? 'var(--success)' : 'var(--warning)';

  return (
    <div className="surface-card chart-tooltip-card rounded-lg px-2.5 py-2 text-[11px] pointer-events-none space-y-1 min-w-[138px]">
      <div className="flex items-center justify-between gap-2.5">
        <span className="inline-flex items-center gap-1.5 font-mono-tabular font-bold text-[var(--text-primary)]">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: pt.ok ? '#10B981' : '#F43F5E' }}
            aria-hidden="true"
          />
          {pt.latencyMs}ms
        </span>
        <span className="font-mono-tabular text-[10px] font-semibold" style={{ color: deltaColor }}>
          {delta === 0 ? 'avg' : `${delta > 0 ? '+' : ''}${delta}ms`}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 tabular-nums text-[var(--text-muted)] text-[10px]">
        <span className="font-semibold" style={{ color: pt.ok ? 'var(--success)' : 'var(--danger)' }}>
          {pt.status === 0 ? 'ERR' : `HTTP ${pt.status}`}
        </span>
        <span className="font-mono-tabular">{pt.label}</span>
      </div>
    </div>
  );
}

export function LatencySparkline({ projectId, summary }: LatencySparklineProps) {
  const { points, avgMs, minMs, maxMs, uptimePct, latestOk } = summary;
  const strokeColor = !latestOk ? '#F43F5E' : uptimePct < 90 ? '#F59E0B' : '#10B981';
  const gradId = `lat_grad_${projectId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <div className="space-y-1.5 pt-1" data-testid={`sparkline-${projectId}`}>
      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
        <span className="text-[11px] font-medium text-[var(--text-muted)]">
          Latency trend
          {points.length > 0 && (
            <span className="ml-1.5 font-mono-tabular text-[var(--text-secondary)]">
              avg {avgMs}ms · {minMs}–{maxMs}ms
            </span>
          )}
        </span>
        <span
          className="font-mono-tabular text-[11px] font-semibold"
          style={{
            color:
              points.length === 0
                ? 'var(--text-muted)'
                : uptimePct >= 95
                  ? 'var(--success)'
                  : uptimePct >= 80
                    ? 'var(--warning)'
                    : 'var(--danger)',
          }}
        >
          {points.length === 0 ? 'No samples' : `${uptimePct}% ok`}
        </span>
      </div>

      {points.length >= 2 ? (
        <div className="h-14 w-full min-w-0 rounded-lg bg-[var(--bg-elevated)] px-1 pt-1.5">
          <ResponsiveContainer width="100%" height="100%" minWidth={120} minHeight={44}>
            <AreaChart data={points} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeColor} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <YAxis hide domain={[0, 'dataMax + 30']} />
              <Tooltip
                content={<SparkTooltip avgMs={avgMs} />}
                cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '3 3', strokeWidth: 1 }}
                wrapperStyle={{ outline: 'none', zIndex: 20 }}
              />
              <Area
                type="monotone"
                dataKey="latencyMs"
                stroke={strokeColor}
                strokeWidth={1.75}
                fill={`url(#${gradId})`}
                isAnimationActive={false}
                dot={props => {
                  const { cx, cy, payload, index } = props;
                  if (cx == null || cy == null) return <g key={`empty-${index}`} />;
                  if (!payload?.ok) {
                    return <circle key={`dot-${index}`} cx={cx} cy={cy} r={3} fill="#F43F5E" stroke="var(--bg-elevated)" strokeWidth={1} />;
                  }
                  return <g key={`dot-${index}`} />;
                }}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--bg-surface)', fill: strokeColor }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-14 w-full rounded-lg bg-[var(--bg-elevated)] flex items-center justify-center text-[11px] text-[var(--text-muted)]">
          {points.length === 1
            ? `1 sample recorded (${points[0].latencyMs}ms) — ping again to plot trend`
            : 'Run Test health or webhook tests to plot latency trend'}
        </div>
      )}
    </div>
  );
}
