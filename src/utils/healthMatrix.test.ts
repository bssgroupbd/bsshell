import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHealthMatrixProbes,
  deriveHealthEndpointUrl,
  evaluateHealthMatrixProbe,
  makeHealthCellKey,
  summarizeHealthMatrix,
} from './healthMatrix';
import { getDefaultState } from '../data/seed';

test('deriveHealthEndpointUrl resolves origin /health safely with fallback', () => {
  assert.equal(deriveHealthEndpointUrl('https://api.bssgroupbd.com/minmax/webhook'), 'https://api.bssgroupbd.com/health');
  assert.equal(
    deriveHealthEndpointUrl('https://putkimari.junayedsorkar.workers.dev'),
    'https://putkimari.junayedsorkar.workers.dev/health',
  );
  assert.equal(deriveHealthEndpointUrl(''), 'https://api.bssgroupbd.com/health');
  assert.equal(deriveHealthEndpointUrl('not-a-url'), 'https://api.bssgroupbd.com/health');
});

test('buildHealthMatrixProbes marks fallback and verify probes configured only when present', () => {
  const state = getDefaultState();
  const [minmax, bss] = state.projects;

  const minmaxProbes = buildHealthMatrixProbes(minmax);
  assert.equal(minmaxProbes.length, 5);
  assert.equal(minmaxProbes.find(p => p.key === 'fallback')?.configured, true);
  assert.equal(minmaxProbes.find(p => p.key === 'verify')?.configured, true);

  const bssNoToken = { ...bss, verifyToken: '', fallbackWorkerUrl: '' };
  const bssProbes = buildHealthMatrixProbes(bssNoToken);
  assert.equal(bssProbes.find(p => p.key === 'verify')?.configured, false);
  assert.equal(bssProbes.find(p => p.key === 'fallback')?.configured, false);
  assert.equal(bssProbes.find(p => p.key === 'health')?.configured, true);
  assert.equal(bssProbes.find(p => p.key === 'cors')?.configured, true);
  assert.equal(bssProbes.find(p => p.key === 'webhook')?.configured, true);
});

test('buildHealthMatrixProbes attaches x-webhook-secret header when configured', () => {
  const project = { ...getDefaultState().projects[0], webhookSecret: 'sec_live_123' };
  const webhookProbe = buildHealthMatrixProbes(project).find(p => p.key === 'webhook');
  assert.equal(webhookProbe?.headers?.['x-webhook-secret'], 'sec_live_123');
});

test('evaluateHealthMatrixProbe classifies pass, warn (4xx/body mismatch), and error (5xx/network)', () => {
  const project = getDefaultState().projects[0];
  const [health, verify, cors] = buildHealthMatrixProbes(project);

  const ok = evaluateHealthMatrixProbe(health, {
    status: 200,
    latencyMs: 120.4,
    responseText: '{"ok": true}',
    mode: 'SIM',
  });
  assert.equal(ok.tone, 'pass');
  assert.equal(ok.latencyMs, 120);

  const bodyMiss = evaluateHealthMatrixProbe(verify, {
    status: 200,
    latencyMs: 90,
    responseText: 'wrong challenge',
    mode: 'LIVE',
  });
  assert.equal(bodyMiss.tone, 'warn');

  const authFail = evaluateHealthMatrixProbe(health, {
    status: 401,
    latencyMs: 85,
    responseText: 'Unauthorized',
    mode: 'LIVE',
  });
  assert.equal(authFail.tone, 'warn');

  const down = evaluateHealthMatrixProbe(cors, {
    status: 0,
    latencyMs: 310,
    responseText: 'CORS error',
    mode: 'LIVE',
  });
  assert.equal(down.tone, 'error');
});

test('summarizeHealthMatrix aggregates healthy, degraded, down, idle counts and pass rate', () => {
  const [minmax, bss] = getDefaultState().projects;
  const cells: Record<string, ReturnType<typeof evaluateHealthMatrixProbe>> = {};

  for (const probe of buildHealthMatrixProbes(minmax)) {
    cells[makeHealthCellKey(minmax.id, probe.key)] = evaluateHealthMatrixProbe(
      probe,
      {
        status: probe.method === 'OPTIONS' ? 204 : 200,
        latencyMs: 100,
        responseText: probe.expectedBodyIncludes || 'ok',
        mode: 'SIM',
      },
      '2026-12-28T10:00:00Z',
    );
  }

  for (const probe of buildHealthMatrixProbes(bss)) {
    if (!probe.configured) continue;
    const status = probe.key === 'webhook' ? 502 : probe.method === 'OPTIONS' ? 204 : 200;
    cells[makeHealthCellKey(bss.id, probe.key)] = evaluateHealthMatrixProbe(
      probe,
      {
        status,
        latencyMs: 200,
        responseText: probe.expectedBodyIncludes || 'ok',
        mode: 'SIM',
      },
      '2026-12-28T10:05:00Z',
    );
  }

  const summary = summarizeHealthMatrix([minmax, bss], cells);
  assert.equal(summary.healthyProjects, 1);
  assert.equal(summary.downProjects, 1);
  assert.equal(summary.degradedProjects, 0);
  assert.equal(summary.idleProjects, 0);
  assert.equal(summary.totalExecutedProbes, 9);
  assert.equal(summary.totalPassedProbes, 8);
  assert.equal(summary.passRate, Math.round((8 / 9) * 100));
  assert.equal(summary.lastSweepAt, '2026-12-28T10:05:00Z');
});
