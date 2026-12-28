import type { Project, RequestRecord, WebhookTestCase, WebhookTestResult } from '../types';
import { GATEWAY_BASE } from './bssLogic';

export interface LatencyPoint {
  index: number;
  label: string;
  latencyMs: number;
  status: number;
  ok: boolean;
  ts: string;
}

export interface ProjectLatencySummary {
  points: LatencyPoint[];
  avgMs: number;
  minMs: number;
  maxMs: number;
  uptimePct: number;
  latestOk: boolean;
}

export function buildProjectLatencySeries(
  projectId: string,
  requestHistory: RequestRecord[],
  limit = 16,
): ProjectLatencySummary {
  const matching = requestHistory
    .filter(r => r.projectId === projectId && typeof r.latencyMs === 'number' && Number.isFinite(r.latencyMs))
    .slice(0, limit)
    .reverse();

  if (!matching.length) {
    return {
      points: [],
      avgMs: 0,
      minMs: 0,
      maxMs: 0,
      uptimePct: 100,
      latestOk: true,
    };
  }

  const points: LatencyPoint[] = matching.map((r, idx) => {
    const ok = r.status >= 200 && r.status < 400;
    let label = `#${idx + 1}`;
    try {
      label = new Date(r.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      // Keep index fallback
    }
    return {
      index: idx + 1,
      label,
      latencyMs: Math.max(0, Math.round(r.latencyMs)),
      status: r.status,
      ok,
      ts: r.ts,
    };
  });

  const latencies = points.map(p => p.latencyMs);
  const avgMs = Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length);
  const minMs = Math.min(...latencies);
  const maxMs = Math.max(...latencies);
  const okCount = points.filter(p => p.ok).length;
  const uptimePct = Math.round((okCount / points.length) * 100);
  const latestOk = points[points.length - 1].ok;

  return { points, avgMs, minMs, maxMs, uptimePct, latestOk };
}

export function getDefaultWebhookTestSuite(project: Project): WebhookTestCase[] {
  const token = project.verifyToken || 'demo_token';
  const challenge = `bss_chk_${project.slug}`;
  const baseUrl = project.gatewayUrl || `${GATEWAY_BASE}/${project.slug}/webhook`;
  const hasSecret = Boolean(project.webhookSecret);

  const validPostHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (hasSecret) validPostHeaders['x-webhook-secret'] = project.webhookSecret;

  const suite: WebhookTestCase[] = [
    {
      id: `ut_health_${project.id}`,
      projectId: project.id,
      name: 'Gateway health check',
      description: 'Confirms /health responds with HTTP 200 and ok status JSON.',
      method: 'GET',
      url: `${GATEWAY_BASE}/health`,
      expectedStatus: [200],
      expectedBodyIncludes: '"ok"',
    },
    {
      id: `ut_verify_ok_${project.id}`,
      projectId: project.id,
      name: 'GET verify challenge accepted',
      description: 'Validates hub.verify_token returns HTTP 200 echoing hub.challenge.',
      method: 'GET',
      url: `${baseUrl}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=${challenge}`,
      expectedStatus: [200],
      expectedBodyIncludes: challenge,
    },
    {
      id: `ut_verify_bad_${project.id}`,
      projectId: project.id,
      name: 'GET invalid verify token rejected',
      description: 'Ensures mismatched hub.verify_token returns HTTP 403.',
      method: 'GET',
      url: `${baseUrl}?hub.mode=subscribe&hub.verify_token=__invalid_token__&hub.challenge=reject_me`,
      expectedStatus: [401, 403],
    },
    {
      id: `ut_post_ok_${project.id}`,
      projectId: project.id,
      name: 'POST webhook payload accepted',
      description: hasSecret
        ? 'Sends signed JSON payload with project x-webhook-secret and expects 200.'
        : 'Sends test.ping JSON payload and expects HTTP 200 acknowledgement.',
      method: 'POST',
      url: baseUrl,
      headers: validPostHeaders,
      body: JSON.stringify({ event: 'test.ping', project: project.slug, suite: 'BSSShell Unit Tests' }),
      expectedStatus: [200, 201, 202],
      expectedBodyIncludes: '"ok"',
    },
    {
      id: `ut_options_cors_${project.id}`,
      projectId: project.id,
      name: 'OPTIONS CORS preflight check',
      description: 'Verifies preflight request returns 200 or 204 without blocking.',
      method: 'OPTIONS',
      url: baseUrl,
      expectedStatus: [200, 204],
    },
  ];

  if (hasSecret) {
    suite.push({
      id: `ut_post_unauth_${project.id}`,
      projectId: project.id,
      name: 'POST missing secret rejected',
      description: 'Confirms unsigned POST requests without x-webhook-secret return HTTP 401.',
      method: 'POST',
      url: baseUrl,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'unauth.probe', project: project.slug }),
      expectedStatus: [401, 403],
    });
  }

  return suite;
}

export function evaluateTestAssertion(
  testCase: WebhookTestCase,
  outcome: { status: number; responseText: string; latencyMs: number; mode: 'SIM' | 'LIVE' | 'PROXY' },
  ranAt = new Date().toISOString(),
): WebhookTestResult {
  const statusOk = testCase.expectedStatus.includes(outcome.status);
  const bodyNeedle = testCase.expectedBodyIncludes?.trim() || '';
  const bodyOk = !bodyNeedle || outcome.responseText.toLowerCase().includes(bodyNeedle.toLowerCase());
  const passed = statusOk && bodyOk;
  const formattedNeedle =
    bodyNeedle.startsWith('"') && bodyNeedle.endsWith('"') ? bodyNeedle : `"${bodyNeedle}"`;
  const expectedDesc = `HTTP ${testCase.expectedStatus.join(' / ')}${bodyNeedle ? ` containing ${formattedNeedle}` : ''}`;

  let detail = '';
  if (passed) {
    detail = `Matched ${expectedDesc} in ${outcome.latencyMs}ms.`;
  } else if (!statusOk) {
    detail = `Expected status ${testCase.expectedStatus.join(' or ')}, got ${outcome.status === 0 ? 'network/CORS error' : `HTTP ${outcome.status}`}.`;
  } else {
    detail = `Status HTTP ${outcome.status} matched, but response body did not include ${formattedNeedle}.`;
  }

  return {
    testId: testCase.id,
    testName: testCase.name,
    method: testCase.method,
    url: testCase.url,
    passed,
    actualStatus: outcome.status,
    expectedDesc,
    detail,
    latencyMs: outcome.latencyMs,
    mode: outcome.mode,
    responseText: outcome.responseText,
    ranAt,
  };
}

export interface SuiteRunLatencyPoint {
  runIndex: number;
  label: string;
  avgLatencyMs: number;
  passed: number;
  failed: number;
  total: number;
  passRate: number;
  mode: 'SIM' | 'LIVE' | 'PROXY';
  ranAt: string;
  allPassed: boolean;
  deltaFromPrevMs: number | null;
  deltaFromAvgMs: number;
}

export interface SuiteRunLatencySummary {
  points: SuiteRunLatencyPoint[];
  latestMs: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  deltaMs: number;
}

export function buildSuiteRunLatencySeries(
  projectId: string,
  runs: import('../types').WebhookTestSuiteRun[],
  limit = 16,
): SuiteRunLatencySummary {
  const matching = runs
    .filter(r => r.projectId === projectId && Number.isFinite(r.avgLatencyMs))
    .slice(0, limit)
    .reverse();

  if (!matching.length) {
    return { points: [], latestMs: 0, avgMs: 0, minMs: 0, maxMs: 0, deltaMs: 0 };
  }

  const rawLatencies = matching.map(r => Math.max(0, Math.round(r.avgLatencyMs)));
  const avgMs = Math.round(rawLatencies.reduce((sum, v) => sum + v, 0) / rawLatencies.length);

  const points: SuiteRunLatencyPoint[] = matching.map((r, idx) => {
    let label = `#${idx + 1}`;
    try {
      label = new Date(r.ranAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      // Keep fallback index label
    }
    const latency = rawLatencies[idx];
    const passRate = r.total > 0 ? Math.round((r.passed / r.total) * 100) : 0;
    return {
      runIndex: idx + 1,
      label,
      avgLatencyMs: latency,
      passed: r.passed,
      failed: r.failed,
      total: r.total,
      passRate,
      mode: r.mode,
      ranAt: r.ranAt,
      allPassed: r.failed === 0,
      deltaFromPrevMs: idx === 0 ? null : latency - rawLatencies[idx - 1],
      deltaFromAvgMs: latency - avgMs,
    };
  });

  const latestMs = rawLatencies[rawLatencies.length - 1];
  const prevMs = rawLatencies.length > 1 ? rawLatencies[rawLatencies.length - 2] : latestMs;

  return {
    points,
    latestMs,
    avgMs,
    minMs: Math.min(...rawLatencies),
    maxMs: Math.max(...rawLatencies),
    deltaMs: latestMs - prevMs,
  };
}

export type WebhookTestStatusFilter = 'all' | 'pass' | 'fail' | 'pending';
export type WebhookTestMethodFilter = 'all' | 'GET' | 'POST' | 'OPTIONS';
export type WebhookTestLatencyFilter = 'all' | 'lt100' | 'lt500' | 'gte500';

export function matchesLatencyRange(
  latencyMs: number | undefined,
  range: WebhookTestLatencyFilter,
): boolean {
  if (range === 'all') return true;
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs)) return false;
  if (range === 'lt100') return latencyMs < 100;
  if (range === 'lt500') return latencyMs < 500;
  return latencyMs >= 500;
}

export interface WebhookTestStatusCounts {
  all: number;
  pass: number;
  fail: number;
  pending: number;
}

export function getWebhookTestStatus(
  testId: string,
  results: Record<string, WebhookTestResult>,
  runningIds?: Set<string>,
): 'running' | 'pass' | 'fail' | 'pending' {
  if (runningIds?.has(testId)) return 'running';
  const res = results[testId];
  if (!res) return 'pending';
  return res.passed ? 'pass' : 'fail';
}

export function computeWebhookTestStatusCounts(
  tests: WebhookTestCase[],
  results: Record<string, WebhookTestResult>,
): WebhookTestStatusCounts {
  const counts: WebhookTestStatusCounts = { all: tests.length, pass: 0, fail: 0, pending: 0 };
  for (const tc of tests) {
    const res = results[tc.id];
    if (!res) counts.pending += 1;
    else if (res.passed) counts.pass += 1;
    else counts.fail += 1;
  }
  return counts;
}

export function filterWebhookTests(
  tests: WebhookTestCase[],
  results: Record<string, WebhookTestResult>,
  options: {
    query: string;
    status: WebhookTestStatusFilter;
    method?: WebhookTestMethodFilter;
    latency?: WebhookTestLatencyFilter;
  },
): WebhookTestCase[] {
  const needle = options.query.trim().toLowerCase();
  const methodFilter = options.method ?? 'all';
  const latencyFilter = options.latency ?? 'all';

  return tests.filter(tc => {
    const res = results[tc.id];

    if (options.status !== 'all') {
      const bucket = !res ? 'pending' : res.passed ? 'pass' : 'fail';
      if (bucket !== options.status) return false;
    }

    if (methodFilter !== 'all' && tc.method !== methodFilter) {
      return false;
    }

    if (!matchesLatencyRange(res?.latencyMs, latencyFilter)) {
      return false;
    }

    if (!needle) return true;

    const haystack = [
      tc.name,
      tc.description,
      tc.method,
      tc.url,
      tc.expectedStatus.join(' '),
      tc.expectedBodyIncludes ?? '',
      res?.detail ?? '',
      res ? (res.passed ? 'pass passed' : 'fail failed') : 'pending',
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(needle);
  });
}

export type SuiteRunStatusFilter = 'all' | 'pass' | 'fail';

export function filterSuiteRuns(
  runs: import('../types').WebhookTestSuiteRun[],
  status: SuiteRunStatusFilter,
  latency: WebhookTestLatencyFilter = 'all',
): import('../types').WebhookTestSuiteRun[] {
  return runs.filter(r => {
    if (status === 'pass' && r.failed !== 0) return false;
    if (status === 'fail' && r.failed === 0) return false;
    if (!matchesLatencyRange(r.avgLatencyMs, latency)) return false;
    return true;
  });
}

