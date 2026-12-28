import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectLatencySeries,
  buildSuccessVsLatencyFromResults,
  buildSuccessVsLatencyFromRuns,
  buildSuiteRunLatencySeries,
  computeWebhookTestStatusCounts,
  evaluateTestAssertion,
  filterSuiteRuns,
  filterWebhookTests,
  getDefaultWebhookTestSuite,
  matchesLatencyRange,
} from './webhookTests';
import { getDefaultState } from '../data/seed';

test('buildProjectLatencySeries computes chronological points, avg, min, max, and uptime percentage', () => {
  const state = getDefaultState();
  const summary = buildProjectLatencySeries('proj_minmax', state.requestHistory);
  assert.equal(summary.points.length, 6);
  // Oldest point comes first chronologically
  assert.equal(summary.points[0].ts, '2026-12-27T14:20:00Z');
  assert.equal(summary.points[summary.points.length - 1].ts, '2026-12-27T16:12:00Z');
  assert.equal(summary.minMs, 121);
  assert.equal(summary.maxMs, 245);
  assert.equal(summary.uptimePct, 83); // 5 of 6 returned 200
  assert.equal(summary.latestOk, true);
});

test('buildProjectLatencySeries handles projects with no history cleanly', () => {
  const summary = buildProjectLatencySeries('proj_empty', []);
  assert.equal(summary.points.length, 0);
  assert.equal(summary.avgMs, 0);
  assert.equal(summary.uptimePct, 100);
});

test('getDefaultWebhookTestSuite includes unauthorized secret test only when webhookSecret is configured', () => {
  const state = getDefaultState();
  const noSecret = getDefaultWebhookTestSuite(state.projects[0]);
  assert.equal(noSecret.some(t => t.id.startsWith('ut_post_unauth_')), false);
  assert.equal(noSecret.length, 5);

  const withSecret = getDefaultWebhookTestSuite({ ...state.projects[0], webhookSecret: 'sec_123' });
  assert.equal(withSecret.some(t => t.id.startsWith('ut_post_unauth_')), true);
  assert.equal(withSecret.length, 6);
});

test('evaluateTestAssertion checks both expected HTTP status and optional body substring', () => {
  const state = getDefaultState();
  const [healthTest] = getDefaultWebhookTestSuite(state.projects[0]);

  const pass = evaluateTestAssertion(healthTest, {
    status: 200,
    responseText: '{"ok": true}',
    latencyMs: 92,
    mode: 'SIM',
  });
  assert.equal(pass.passed, true);

  const failStatus = evaluateTestAssertion(healthTest, {
    status: 500,
    responseText: '{"ok": false}',
    latencyMs: 180,
    mode: 'SIM',
  });
  assert.equal(failStatus.passed, false);
  assert.ok(failStatus.detail.includes('HTTP 500'));

  const failBody = evaluateTestAssertion(healthTest, {
    status: 200,
    responseText: 'plain text response',
    latencyMs: 65,
    mode: 'SIM',
  });
  assert.equal(failBody.passed, false);
  assert.ok(failBody.detail.includes('did not include'));
});

test('buildSuiteRunLatencySeries orders runs chronologically and computes summary stats and deltas', () => {
  const state = getDefaultState();
  const summary = buildSuiteRunLatencySeries('proj_minmax', state.webhookTestRuns);
  assert.ok(summary.points.length >= 2);
  assert.equal(summary.points[0].runIndex, 1);
  assert.equal(summary.points[0].deltaFromPrevMs, null);
  assert.equal(
    summary.points[1].deltaFromPrevMs,
    summary.points[1].avgLatencyMs - summary.points[0].avgLatencyMs,
  );
  assert.equal(summary.points[0].deltaFromAvgMs, summary.points[0].avgLatencyMs - summary.avgMs);
  assert.ok(new Date(summary.points[0].ranAt).getTime() < new Date(summary.points[summary.points.length - 1].ranAt).getTime());
  assert.equal(summary.latestMs, summary.points[summary.points.length - 1].avgLatencyMs);
  assert.ok(summary.minMs <= summary.avgMs && summary.avgMs <= summary.maxMs);

  const empty = buildSuiteRunLatencySeries('proj_none', []);
  assert.equal(empty.points.length, 0);
  assert.equal(empty.deltaMs, 0);
});

test('computeWebhookTestStatusCounts and filterWebhookTests filter by query, status, method, and latency range', () => {
  const state = getDefaultState();
  const suite = getDefaultWebhookTestSuite(state.projects[0]);
  const [health, verifyOk, verifyBad, postOk] = suite;

  const results = {
    [health.id]: evaluateTestAssertion(health, { status: 200, responseText: '{"ok":true}', latencyMs: 85, mode: 'SIM' }),
    [verifyOk.id]: evaluateTestAssertion(verifyOk, { status: 500, responseText: 'err', latencyMs: 140, mode: 'SIM' }),
    [verifyBad.id]: evaluateTestAssertion(verifyBad, { status: 403, responseText: 'forbidden', latencyMs: 90, mode: 'SIM' }),
    [postOk.id]: evaluateTestAssertion(postOk, { status: 200, responseText: '{"ok":true}', latencyMs: 620, mode: 'SIM' }),
  };

  const counts = computeWebhookTestStatusCounts(suite, results);
  assert.deepEqual(counts, { all: 5, pass: 3, fail: 1, pending: 1 });

  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'pass' }).length, 3);
  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'fail' }).length, 1);
  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'pending' }).length, 1);
  assert.equal(filterWebhookTests(suite, results, { query: 'cors', status: 'all' }).length, 1);
  assert.equal(filterWebhookTests(suite, results, { query: 'http 500', status: 'fail' }).length, 1);
  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'all', method: 'POST' }).length, 1);
  assert.equal(filterWebhookTests(suite, results, { query: 'verify', status: 'pass', method: 'GET' }).length, 1);
  assert.equal(filterWebhookTests(suite, results, { query: 'nonexistent', status: 'all' }).length, 0);

  // Latency range assertions
  assert.equal(matchesLatencyRange(undefined, 'all'), true);
  assert.equal(matchesLatencyRange(undefined, 'lt100'), false);
  assert.equal(matchesLatencyRange(99, 'lt100'), true);
  assert.equal(matchesLatencyRange(100, 'lt100'), false);
  assert.equal(matchesLatencyRange(499, 'lt500'), true);
  assert.equal(matchesLatencyRange(500, 'lt500'), false);
  assert.equal(matchesLatencyRange(500, 'gte500'), true);

  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'all', latency: 'lt100' }).length, 2);
  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'all', latency: 'lt500' }).length, 3);
  assert.equal(filterWebhookTests(suite, results, { query: '', status: 'all', latency: 'gte500' }).length, 1);
});

test('filterSuiteRuns narrows suite runs by pass/fail status and latency range', () => {
  const state = getDefaultState();
  const minmaxRuns = state.webhookTestRuns.filter(r => r.projectId === 'proj_minmax');
  assert.equal(filterSuiteRuns(minmaxRuns, 'all').length, minmaxRuns.length);
  assert.ok(filterSuiteRuns(minmaxRuns, 'pass').every(r => r.failed === 0));
  assert.ok(filterSuiteRuns(minmaxRuns, 'fail').every(r => r.failed > 0));
  assert.equal(
    filterSuiteRuns(minmaxRuns, 'pass').length + filterSuiteRuns(minmaxRuns, 'fail').length,
    minmaxRuns.length,
  );

  // Verify latency buckets across all seeded runs (includes 96ms for BSS Core)
  const bssRuns = state.webhookTestRuns.filter(r => r.projectId === 'proj_bss');
  assert.equal(filterSuiteRuns(bssRuns, 'all', 'lt100').length, 1);
  assert.equal(filterSuiteRuns(bssRuns, 'all', 'lt500').length, 2);
  assert.equal(filterSuiteRuns(bssRuns, 'all', 'gte500').length, 0);
});

test('buildSuccessVsLatencyFromRuns aggregates scatter points, pass/fail avg latency, and buckets', () => {
  const state = getDefaultState();
  const summary = buildSuccessVsLatencyFromRuns('proj_minmax', state.webhookTestRuns);
  assert.equal(summary.points.length, 4);
  assert.equal(summary.overallSuccessRate, 95); // 19/20 passed across 4 seeded runs
  assert.equal(summary.minLatencyMs, 152);
  assert.equal(summary.maxLatencyMs, 214);
  assert.equal(summary.failAvgLatencyMs, 214);
  assert.equal(summary.passAvgLatencyMs, Math.round((152 + 168 + 189) / 3));

  const bucket100to249 = summary.buckets.find(b => b.id === '100to249');
  assert.ok(bucket100to249);
  assert.equal(bucket100to249.count, 4);
  assert.equal(bucket100to249.passed, 19);
  assert.equal(bucket100to249.failed, 1);
  assert.equal(bucket100to249.successRate, 95);

  const empty = buildSuccessVsLatencyFromRuns('proj_missing', []);
  assert.equal(empty.points.length, 0);
  assert.equal(empty.overallSuccessRate, null);
  assert.equal(empty.passAvgLatencyMs, null);
  assert.equal(empty.failAvgLatencyMs, null);
  assert.equal(empty.buckets.length, 4);
  assert.ok(empty.buckets.every(b => b.count === 0 && b.successRate === null));
});

test('buildSuccessVsLatencyFromResults maps evaluated assertions into latency distribution buckets', () => {
  const state = getDefaultState();
  const suite = getDefaultWebhookTestSuite(state.projects[0]);
  const [health, verifyOk, verifyBad, postOk] = suite;
  const results = {
    [health.id]: evaluateTestAssertion(health, { status: 200, responseText: '{"ok":true}', latencyMs: 75, mode: 'SIM' }),
    [verifyOk.id]: evaluateTestAssertion(verifyOk, { status: 200, responseText: 'bss_chk_minmax', latencyMs: 180, mode: 'SIM' }),
    [verifyBad.id]: evaluateTestAssertion(verifyBad, { status: 500, responseText: 'err', latencyMs: 320, mode: 'SIM' }),
    [postOk.id]: evaluateTestAssertion(postOk, { status: 502, responseText: 'bad gw', latencyMs: 640, mode: 'SIM' }),
  };

  const summary = buildSuccessVsLatencyFromResults(suite, results);
  assert.equal(summary.points.length, 4);
  assert.equal(summary.overallSuccessRate, 50);
  assert.equal(summary.passAvgLatencyMs, Math.round((75 + 180) / 2));
  assert.equal(summary.failAvgLatencyMs, Math.round((320 + 640) / 2));
  assert.deepEqual(
    summary.buckets.map(b => [b.id, b.count, b.successRate]),
    [
      ['lt100', 1, 100],
      ['100to249', 1, 100],
      ['250to499', 1, 0],
      ['gte500', 1, 0],
    ],
  );
});


