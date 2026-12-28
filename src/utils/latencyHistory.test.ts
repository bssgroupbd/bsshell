import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoricalLatencySeries,
  classifyStatusTone,
  computeNearestRankPercentile,
  formatShortEndpoint,
} from './latencyHistory';
import { getDefaultState } from '../data/seed';

test('classifyStatusTone maps HTTP codes cleanly to ok, warn, and error', () => {
  assert.equal(classifyStatusTone(200), 'ok');
  assert.equal(classifyStatusTone(204), 'ok');
  assert.equal(classifyStatusTone(302), 'ok');
  assert.equal(classifyStatusTone(401), 'warn');
  assert.equal(classifyStatusTone(404), 'warn');
  assert.equal(classifyStatusTone(500), 'error');
  assert.equal(classifyStatusTone(0), 'error');
});

test('computeNearestRankPercentile handles unsorted, single, and empty arrays', () => {
  assert.equal(computeNearestRankPercentile([], 95), 0);
  assert.equal(computeNearestRankPercentile([120], 95), 120);
  assert.equal(computeNearestRankPercentile([200, 100, 150, 300, 50], 95), 300);
  assert.equal(computeNearestRankPercentile([10, 20, 30, 40, 50], 50), 30);
});

test('formatShortEndpoint strips origin and condenses query strings', () => {
  assert.equal(formatShortEndpoint('https://api.bssgroupbd.com/minmax/webhook'), '/minmax/webhook');
  assert.equal(
    formatShortEndpoint('https://api.bssgroupbd.com/bss/webhook?hub.verify_token=secret'),
    '/bss/webhook?…',
  );
  assert.equal(formatShortEndpoint('invalid-url'), 'invalid-url');
});

test('buildHistoricalLatencySeries sorts chronologically, respects project filter and limit, and computes stats', () => {
  const state = getDefaultState();
  const all = buildHistoricalLatencySeries(state.requestHistory, state.projects, { limit: 'all' });
  assert.equal(all.points.length, state.requestHistory.length);
  assert.ok(new Date(all.points[0].ts).getTime() <= new Date(all.points[all.points.length - 1].ts).getTime());
  assert.ok(all.minMs <= all.avgMs && all.avgMs <= all.maxMs);
  assert.ok(all.p95Ms >= all.avgMs && all.p95Ms <= all.maxMs);
  assert.equal(all.successRate, Math.round((11 / 12) * 100)); // 11 of 12 seeded requests returned 200

  const limited = buildHistoricalLatencySeries(state.requestHistory, state.projects, { limit: 4 });
  assert.equal(limited.points.length, 4);

  const minmax = buildHistoricalLatencySeries(state.requestHistory, state.projects, {
    projectId: 'proj_minmax',
    limit: 'all',
  });
  assert.equal(minmax.points.length, 6);
  assert.ok(minmax.points.every(p => p.projectId === 'proj_minmax'));
  assert.equal(minmax.points[0].projectName, 'MinMax Family');

  const scoped = buildHistoricalLatencySeries(state.requestHistory, state.projects, {
    allowedProjectIds: new Set(['proj_bss']),
    limit: 'all',
  });
  assert.equal(scoped.points.length, 6);
  assert.ok(scoped.points.every(p => p.projectId === 'proj_bss'));

  const empty = buildHistoricalLatencySeries([], state.projects);
  assert.equal(empty.points.length, 0);
  assert.equal(empty.successRate, null);
  assert.equal(empty.deltaMs, 0);
});
