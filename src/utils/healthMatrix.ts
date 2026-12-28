import type { Project } from '../types';
import { GATEWAY_BASE } from './bssLogic';

export type HealthMatrixProbeKey = 'health' | 'verify' | 'cors' | 'webhook' | 'fallback';

export const HEALTH_MATRIX_COLUMNS: Array<{
  key: HealthMatrixProbeKey;
  label: string;
  hint: string;
}> = [
  { key: 'health', label: 'Health', hint: 'GET /health' },
  { key: 'verify', label: 'Verify', hint: 'GET challenge' },
  { key: 'cors', label: 'CORS', hint: 'OPTIONS preflight' },
  { key: 'webhook', label: 'Webhook', hint: 'POST payload' },
  { key: 'fallback', label: 'Fallback', hint: 'Fallback /health' },
];

export interface HealthMatrixProbe {
  projectId: string;
  projectSlug: string;
  key: HealthMatrixProbeKey;
  label: string;
  configured: boolean;
  skipReason?: string;
  method: 'GET' | 'POST' | 'OPTIONS';
  url: string;
  headers?: Record<string, string>;
  body?: string | null;
  expectedStatus: number[];
  expectedBodyIncludes?: string;
}

export type HealthCellTone = 'pass' | 'warn' | 'error' | 'skipped' | 'running' | 'idle';

export interface HealthMatrixCellResult {
  projectId: string;
  key: HealthMatrixProbeKey;
  tone: HealthCellTone;
  status: number | null;
  latencyMs: number | null;
  mode: 'SIM' | 'PROXY' | 'LIVE' | null;
  detail: string;
  url: string;
  ranAt: string | null;
}

export type HealthRowStatus = 'healthy' | 'degraded' | 'down' | 'running' | 'idle';

export interface HealthMatrixRowSummary {
  projectId: string;
  projectName: string;
  projectSlug: string;
  status: HealthRowStatus;
  passed: number;
  failed: number;
  executed: number;
  configuredCount: number;
  avgLatencyMs: number | null;
  cells: Record<HealthMatrixProbeKey, HealthMatrixCellResult>;
}

export interface HealthMatrixSummary {
  rows: HealthMatrixRowSummary[];
  healthyProjects: number;
  degradedProjects: number;
  downProjects: number;
  idleProjects: number;
  totalConfiguredProbes: number;
  totalExecutedProbes: number;
  totalPassedProbes: number;
  passRate: number | null;
  avgLatencyMs: number | null;
  lastSweepAt: string | null;
}

export function deriveHealthEndpointUrl(rawUrl: string | undefined | null, fallbackBase = GATEWAY_BASE): string {
  const candidate = String(rawUrl || '').trim();
  if (candidate && /^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      return `${parsed.origin}/health`;
    } catch {
      // Fall through to default gateway
    }
  }
  return `${fallbackBase.replace(/\/+$/, '')}/health`;
}

export function buildHealthMatrixProbes(project: Project): HealthMatrixProbe[] {
  const gatewayUrl = String(project.gatewayUrl || '').trim() || `${GATEWAY_BASE}/${project.slug}/webhook`;
  const healthUrl = deriveHealthEndpointUrl(gatewayUrl);
  const hasVerify = Boolean(project.verifyToken?.trim());
  const challenge = `bss_mx_${project.slug}`;
  const verifyUrl = hasVerify
    ? `${gatewayUrl}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(project.verifyToken.trim())}&hub.challenge=${encodeURIComponent(challenge)}`
    : gatewayUrl;

  const webhookHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (project.webhookSecret?.trim()) {
    webhookHeaders['x-webhook-secret'] = project.webhookSecret.trim();
  }

  const fallbackRaw = String(project.fallbackWorkerUrl || '').trim();
  const hasFallback = Boolean(fallbackRaw && /^https?:\/\//i.test(fallbackRaw));

  return [
    {
      projectId: project.id,
      projectSlug: project.slug,
      key: 'health',
      label: 'Health',
      configured: true,
      method: 'GET',
      url: healthUrl,
      expectedStatus: [200],
      expectedBodyIncludes: '"ok"',
    },
    {
      projectId: project.id,
      projectSlug: project.slug,
      key: 'verify',
      label: 'Verify',
      configured: hasVerify,
      skipReason: hasVerify ? undefined : 'No verify token configured',
      method: 'GET',
      url: verifyUrl,
      expectedStatus: [200],
      expectedBodyIncludes: hasVerify ? challenge : undefined,
    },
    {
      projectId: project.id,
      projectSlug: project.slug,
      key: 'cors',
      label: 'CORS',
      configured: true,
      method: 'OPTIONS',
      url: gatewayUrl,
      expectedStatus: [200, 204],
    },
    {
      projectId: project.id,
      projectSlug: project.slug,
      key: 'webhook',
      label: 'Webhook',
      configured: true,
      method: 'POST',
      url: gatewayUrl,
      headers: webhookHeaders,
      body: JSON.stringify({ event: 'health.matrix', project: project.slug }),
      expectedStatus: [200, 201, 202],
      expectedBodyIncludes: '"ok"',
    },
    {
      projectId: project.id,
      projectSlug: project.slug,
      key: 'fallback',
      label: 'Fallback',
      configured: hasFallback,
      skipReason: hasFallback ? undefined : 'No fallback worker configured',
      method: 'GET',
      url: hasFallback ? deriveHealthEndpointUrl(fallbackRaw) : '',
      expectedStatus: [200],
      expectedBodyIncludes: '"ok"',
    },
  ];
}

export function evaluateHealthMatrixProbe(
  probe: HealthMatrixProbe,
  outcome: { status: number; latencyMs: number; responseText: string; mode: 'SIM' | 'PROXY' | 'LIVE' },
  ranAt = new Date().toISOString(),
): HealthMatrixCellResult {
  if (!probe.configured) {
    return {
      projectId: probe.projectId,
      key: probe.key,
      tone: 'skipped',
      status: null,
      latencyMs: null,
      mode: null,
      detail: probe.skipReason || 'Not configured',
      url: probe.url,
      ranAt: null,
    };
  }

  const statusOk = probe.expectedStatus.includes(outcome.status);
  const needle = probe.expectedBodyIncludes?.trim() || '';
  const bodyOk = !needle || outcome.responseText.toLowerCase().includes(needle.toLowerCase());

  let tone: HealthCellTone = 'pass';
  let detail = `HTTP ${outcome.status} in ${Math.round(outcome.latencyMs)}ms`;

  if (!statusOk) {
    tone = outcome.status === 0 || outcome.status >= 500 ? 'error' : 'warn';
    detail =
      outcome.status === 0
        ? `Network/CORS error (expected ${probe.expectedStatus.join('/')})`
        : `HTTP ${outcome.status} (expected ${probe.expectedStatus.join('/')})`;
  } else if (!bodyOk) {
    tone = 'warn';
    detail = `HTTP ${outcome.status}, missing expected response token`;
  }

  return {
    projectId: probe.projectId,
    key: probe.key,
    tone,
    status: outcome.status,
    latencyMs: Math.max(0, Math.round(outcome.latencyMs)),
    mode: outcome.mode,
    detail,
    url: probe.url,
    ranAt,
  };
}

export function makeHealthCellKey(projectId: string, key: HealthMatrixProbeKey): string {
  return `${projectId}::${key}`;
}

export function summarizeHealthMatrix(
  activeProjects: Project[],
  cellResults: Record<string, HealthMatrixCellResult>,
  runningKeys: Set<string> = new Set(),
): HealthMatrixSummary {
  let healthyProjects = 0;
  let degradedProjects = 0;
  let downProjects = 0;
  let idleProjects = 0;
  let totalConfiguredProbes = 0;
  let totalExecutedProbes = 0;
  let totalPassedProbes = 0;
  const allLatencies: number[] = [];
  let latestTs: string | null = null;

  const rows: HealthMatrixRowSummary[] = activeProjects.map(project => {
    const probes = buildHealthMatrixProbes(project);
    const cells = {} as Record<HealthMatrixProbeKey, HealthMatrixCellResult>;
    let passed = 0;
    let failed = 0;
    let executed = 0;
    let hasError = false;
    let hasRunning = false;
    let configuredCount = 0;
    const rowLatencies: number[] = [];

    for (const probe of probes) {
      if (probe.configured) configuredCount += 1;
      const cellId = makeHealthCellKey(project.id, probe.key);
      if (runningKeys.has(cellId)) {
        hasRunning = true;
        cells[probe.key] = {
          projectId: project.id,
          key: probe.key,
          tone: 'running',
          status: null,
          latencyMs: null,
          mode: null,
          detail: 'Running probe…',
          url: probe.url,
          ranAt: null,
        };
        continue;
      }

      if (!probe.configured) {
        cells[probe.key] = {
          projectId: project.id,
          key: probe.key,
          tone: 'skipped',
          status: null,
          latencyMs: null,
          mode: null,
          detail: probe.skipReason || 'Not configured',
          url: probe.url,
          ranAt: null,
        };
        continue;
      }

      const stored = cellResults[cellId];
      if (!stored) {
        cells[probe.key] = {
          projectId: project.id,
          key: probe.key,
          tone: 'idle',
          status: null,
          latencyMs: null,
          mode: null,
          detail: 'Not tested yet',
          url: probe.url,
          ranAt: null,
        };
        continue;
      }

      cells[probe.key] = stored;
      executed += 1;
      if (stored.tone === 'pass') passed += 1;
      else {
        failed += 1;
        if (stored.tone === 'error') hasError = true;
      }
      if (typeof stored.latencyMs === 'number' && Number.isFinite(stored.latencyMs)) {
        rowLatencies.push(stored.latencyMs);
        allLatencies.push(stored.latencyMs);
      }
      if (stored.ranAt && (!latestTs || stored.ranAt > latestTs)) {
        latestTs = stored.ranAt;
      }
    }

    totalConfiguredProbes += configuredCount;
    totalExecutedProbes += executed;
    totalPassedProbes += passed;

    let status: HealthRowStatus = 'idle';
    if (hasRunning) status = 'running';
    else if (executed === 0) status = 'idle';
    else if (hasError) status = 'down';
    else if (failed > 0) status = 'degraded';
    else status = 'healthy';

    if (status === 'healthy') healthyProjects += 1;
    else if (status === 'degraded') degradedProjects += 1;
    else if (status === 'down') downProjects += 1;
    else if (status === 'idle') idleProjects += 1;

    return {
      projectId: project.id,
      projectName: project.name,
      projectSlug: project.slug,
      status,
      passed,
      failed,
      executed,
      configuredCount,
      avgLatencyMs: rowLatencies.length
        ? Math.round(rowLatencies.reduce((s, v) => s + v, 0) / rowLatencies.length)
        : null,
      cells,
    };
  });

  return {
    rows,
    healthyProjects,
    degradedProjects,
    downProjects,
    idleProjects,
    totalConfiguredProbes,
    totalExecutedProbes,
    totalPassedProbes,
    passRate: totalExecutedProbes > 0 ? Math.round((totalPassedProbes / totalExecutedProbes) * 100) : null,
    avgLatencyMs: allLatencies.length
      ? Math.round(allLatencies.reduce((s, v) => s + v, 0) / allLatencies.length)
      : null,
    lastSweepAt: latestTs,
  };
}
