import type {
  ErrorItem,
  Project,
  RequestRecord,
  TerminalLog,
  WebhookTestSuiteRun,
} from '../types';
import { maskHeaders } from './bssLogic';

const SENSITIVE_QUERY_KEYS = [
  'hub.verify_token',
  'verify_token',
  'token',
  'secret',
  'access_token',
  'api_key',
  'apikey',
  'key',
];

export interface SanitizedProjectAuditMeta {
  id: string;
  name: string;
  slug: string;
  env: Project['env'];
  status: Project['status'];
  archived: boolean;
  gatewayUrl: string;
  fallbackWorkerUrl: string;
  erpTargetUrl: string;
  githubUrl: string;
  githubRepo?: string;
  defaultWorkflow?: string;
  cloudflareAccountId?: string;
  lastPingAt: string | null;
  lastLatencyMs: number | null;
  lastStatus: number | null;
  notes: string;
}

export interface ProjectAuditExportSummary {
  requestCount: number;
  successCount: number;
  errorCount: number;
  successRatePct: number | null;
  avgLatencyMs: number | null;
  auditLogCount: number;
  openErrorCount: number;
  resolvedErrorCount: number;
  webhookSuiteRunCount: number;
}

export interface ProjectAuditExportBundle {
  schemaVersion: '1.0';
  exportedAt: string;
  scope: 'project' | 'workspace';
  project: SanitizedProjectAuditMeta | null;
  summary: ProjectAuditExportSummary;
  auditLogs: TerminalLog[];
  requestHistory: RequestRecord[];
  errors: ErrorItem[];
  webhookTestRuns: WebhookTestSuiteRun[];
}

export function maskUrlSecrets(rawUrl: string): string {
  const input = String(rawUrl || '');
  if (!input) return '';
  try {
    const parsed = new URL(input);
    for (const paramKey of Array.from(parsed.searchParams.keys())) {
      const lower = paramKey.toLowerCase();
      if (SENSITIVE_QUERY_KEYS.some(sensitive => lower === sensitive || lower.endsWith(`_${sensitive}`))) {
        parsed.searchParams.set(paramKey, 'REDACTED');
      }
    }
    return parsed.toString();
  } catch {
    return input.replace(
      /([?&](?:hub\.verify_token|verify_token|token|secret|access_token|api_key|apikey|key)=)[^&#]*/gi,
      '$1REDACTED',
    );
  }
}

export function maskAuditText(text: string): string {
  return String(text || '')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/\bcfut_[A-Za-z0-9_-]{12,}/g, 'cfut_[REDACTED]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{12,}/g, 'gh_[REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}/g, 'github_pat_[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}/g, 'AIza[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, 'sk-[REDACTED]')
    .replace(
      /([?&](?:hub\.verify_token|verify_token|token|secret|access_token|api_key|apikey|key)=)[^&#\s"']*/gi,
      '$1REDACTED',
    );
}

export function sanitizeProjectForAudit(project: Project): SanitizedProjectAuditMeta {
  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    env: project.env,
    status: project.status,
    archived: project.archived,
    gatewayUrl: project.gatewayUrl,
    fallbackWorkerUrl: project.fallbackWorkerUrl,
    erpTargetUrl: project.erpTargetUrl,
    githubUrl: project.githubUrl,
    ...(project.githubRepo ? { githubRepo: project.githubRepo } : {}),
    ...(project.defaultWorkflow ? { defaultWorkflow: project.defaultWorkflow } : {}),
    ...(project.cloudflareAccountId ? { cloudflareAccountId: project.cloudflareAccountId } : {}),
    lastPingAt: project.lastPingAt,
    lastLatencyMs: project.lastLatencyMs,
    lastStatus: project.lastStatus,
    notes: maskAuditText(project.notes || ''),
  };
}

export function sanitizeRequestRecordForAudit(record: RequestRecord): RequestRecord {
  return {
    ...record,
    url: maskUrlSecrets(record.url),
    headers: maskHeaders(record.headers || {}),
    payload: maskAuditText(record.payload || ''),
    response: maskAuditText(record.response || ''),
  };
}

export function buildAuditExportFilename(projectSlug?: string | null, nowIso?: string): string {
  const safeSlug = (projectSlug || 'workspace')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'workspace';
  const datePart = (nowIso || new Date().toISOString()).slice(0, 10);
  return `bssshell-${safeSlug}-audit-${datePart}.json`;
}

export function buildProjectAuditExport({
  project,
  requestHistory,
  terminalLogs,
  errors = [],
  webhookTestRuns = [],
  exportedAt = new Date().toISOString(),
}: {
  project: Project | null;
  requestHistory: RequestRecord[];
  terminalLogs: TerminalLog[];
  errors?: ErrorItem[];
  webhookTestRuns?: WebhookTestSuiteRun[];
  exportedAt?: string;
}): ProjectAuditExportBundle {
  const scopedRequests = project
    ? requestHistory.filter(r => r.projectId === project.id)
    : requestHistory;
  const maskedRequests = scopedRequests.map(sanitizeRequestRecordForAudit);

  const scopedErrors = project ? errors.filter(e => e.projectId === project.id) : errors;
  const scopedRuns = project
    ? webhookTestRuns.filter(run => run.projectId === project.id)
    : webhookTestRuns;

  const maskedLogs: TerminalLog[] = terminalLogs.map(log => ({
    ts: log.ts,
    level: log.level,
    text: maskAuditText(log.text),
  }));

  const successCount = maskedRequests.filter(r => r.status >= 200 && r.status < 400).length;
  const errorCount = maskedRequests.length - successCount;
  const latencies = maskedRequests
    .map(r => r.latencyMs)
    .filter((ms): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0);

  return {
    schemaVersion: '1.0',
    exportedAt,
    scope: project ? 'project' : 'workspace',
    project: project ? sanitizeProjectForAudit(project) : null,
    summary: {
      requestCount: maskedRequests.length,
      successCount,
      errorCount,
      successRatePct: maskedRequests.length
        ? Math.round((successCount / maskedRequests.length) * 100)
        : null,
      avgLatencyMs: latencies.length
        ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / latencies.length)
        : null,
      auditLogCount: maskedLogs.length,
      openErrorCount: scopedErrors.filter(e => e.status === 'open').length,
      resolvedErrorCount: scopedErrors.filter(e => e.status === 'resolved').length,
      webhookSuiteRunCount: scopedRuns.length,
    },
    auditLogs: maskedLogs,
    requestHistory: maskedRequests,
    errors: scopedErrors,
    webhookTestRuns: scopedRuns,
  };
}
