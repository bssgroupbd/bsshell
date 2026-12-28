import type { Project, RequestRecord } from '../types';

export type LatencyHistoryTone = 'ok' | 'warn' | 'error';

export interface HistoricalLatencyPoint {
  index: number;
  id: string;
  label: string;
  ts: string;
  latencyMs: number;
  status: number;
  method: string;
  mode: RequestRecord['mode'];
  projectId: string | null;
  projectName: string;
  url: string;
  tone: LatencyHistoryTone;
}

export interface HistoricalLatencySummary {
  points: HistoricalLatencyPoint[];
  avgMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
  successRate: number | null;
  latestMs: number;
  deltaMs: number;
}

export function classifyStatusTone(status: number): LatencyHistoryTone {
  if (status >= 200 && status < 400) return 'ok';
  if (status >= 400 && status < 500) return 'warn';
  return 'error';
}

export function computeNearestRankPercentile(values: number[], percentile: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((Math.max(0, Math.min(100, percentile)) / 100) * sorted.length);
  const idx = Math.max(0, Math.min(sorted.length - 1, rank - 1));
  return sorted[idx];
}

export function formatShortEndpoint(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const path = `${parsed.pathname}${parsed.search ? '?…' : ''}`;
    return path || '/';
  } catch {
    return rawUrl.slice(0, 48);
  }
}

export function buildHistoricalLatencySeries(
  requestHistory: RequestRecord[],
  projects: Project[],
  options: {
    projectId?: string | 'all';
    allowedProjectIds?: Set<string>;
    limit?: number | 'all';
  } = {},
): HistoricalLatencySummary {
  const { projectId = 'all', allowedProjectIds, limit = 16 } = options;
  const projectMap = new Map(projects.map(p => [p.id, p.name]));

  const filtered = requestHistory.filter(r => {
    if (typeof r.latencyMs !== 'number' || !Number.isFinite(r.latencyMs)) return false;
    if (projectId !== 'all') {
      if (r.projectId !== projectId) return false;
    } else if (allowedProjectIds) {
      if (!r.projectId || !allowedProjectIds.has(r.projectId)) return false;
    }
    return true;
  });

  // requestHistory is newest-first; sort chronologically by timestamp (tie-break preserving order)
  const ordered = [...filtered].sort((a, b) => {
    const ta = new Date(a.ts).getTime();
    const tb = new Date(b.ts).getTime();
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    return 0;
  });

  const sliced = typeof limit === 'number' && limit > 0 ? ordered.slice(-limit) : ordered;

  if (!sliced.length) {
    return {
      points: [],
      avgMs: 0,
      p95Ms: 0,
      minMs: 0,
      maxMs: 0,
      successRate: null,
      latestMs: 0,
      deltaMs: 0,
    };
  }

  const points: HistoricalLatencyPoint[] = sliced.map((r, idx) => {
    let label = `#${idx + 1}`;
    try {
      const dt = new Date(r.ts);
      if (!Number.isNaN(dt.getTime())) {
        label = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    } catch {
      // Keep fallback label
    }
    return {
      index: idx + 1,
      id: r.id,
      label,
      ts: r.ts,
      latencyMs: Math.max(0, Math.round(r.latencyMs)),
      status: r.status,
      method: r.method,
      mode: r.mode,
      projectId: r.projectId,
      projectName: r.projectId ? projectMap.get(r.projectId) || 'Project' : 'Gateway',
      url: r.url,
      tone: classifyStatusTone(r.status),
    };
  });

  const latencies = points.map(p => p.latencyMs);
  const avgMs = Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length);
  const p95Ms = computeNearestRankPercentile(latencies, 95);
  const minMs = Math.min(...latencies);
  const maxMs = Math.max(...latencies);
  const okCount = points.filter(p => p.tone === 'ok').length;
  const successRate = Math.round((okCount / points.length) * 100);
  const latestMs = latencies[latencies.length - 1];
  const prevMs = latencies.length > 1 ? latencies[latencies.length - 2] : latestMs;

  return {
    points,
    avgMs,
    p95Ms,
    minMs,
    maxMs,
    successRate,
    latestMs,
    deltaMs: latestMs - prevMs,
  };
}
