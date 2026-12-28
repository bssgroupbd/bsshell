import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuditExportFilename,
  buildProjectAuditExport,
  maskAuditText,
  maskUrlSecrets,
} from './auditExport';
import { getDefaultState } from '../data/seed';

test('maskUrlSecrets redacts verify tokens and secret query params', () => {
  const url = 'https://api.bssgroupbd.com/minmax/webhook?hub.mode=subscribe&hub.verify_token=super_secret_123&api_key=abc999&keep=yes';
  const masked = maskUrlSecrets(url);
  assert.ok(!masked.includes('super_secret_123'));
  assert.ok(!masked.includes('abc999'));
  assert.ok(masked.includes('hub.verify_token=REDACTED'));
  assert.ok(masked.includes('api_key=REDACTED'));
  assert.ok(masked.includes('keep=yes'));
});

test('maskAuditText redacts bearer tokens, Cloudflare tokens, GitHub PATs, and query secrets', () => {
  const raw = 'curl -H "Authorization: Bearer my_live_secret_token_999" cfut_1234567890abcdef ghp_1234567890abcdef ?token=secretval';
  const masked = maskAuditText(raw);
  assert.ok(!masked.includes('my_live_secret_token_999'));
  assert.ok(!masked.includes('cfut_1234567890abcdef'));
  assert.ok(!masked.includes('ghp_1234567890abcdef'));
  assert.ok(!masked.includes('secretval'));
  assert.ok(masked.includes('Bearer [REDACTED]'));
  assert.ok(masked.includes('cfut_[REDACTED]'));
  assert.ok(masked.includes('gh_[REDACTED]'));
  assert.ok(masked.includes('token=REDACTED'));
});

test('buildAuditExportFilename produces clean slug and ISO date filename', () => {
  assert.equal(
    buildAuditExportFilename('MinMax Family', '2026-12-28T19:45:00.000Z'),
    'bssshell-minmax-family-audit-2026-12-28.json',
  );
  assert.equal(buildAuditExportFilename(null, '2026-12-28T19:45:00.000Z'), 'bssshell-workspace-audit-2026-12-28.json');
});

test('buildProjectAuditExport filters to active project, excludes secrets, and computes accurate summary', () => {
  const state = getDefaultState();
  const project = { ...state.projects[0], webhookSecret: 'wh_secret_test_value_xyz' };
  const other = state.projects[1];

  const bundle = buildProjectAuditExport({
    project,
    exportedAt: '2026-12-28T19:45:00.000Z',
    requestHistory: [
      {
        id: 'r1',
        projectId: project.id,
        method: 'GET',
        url: 'https://api.bssgroupbd.com/minmax/webhook?hub.verify_token=secret123',
        status: 200,
        mode: 'PROXY',
        latencyMs: 100,
        ts: '2026-12-28T19:40:00.000Z',
        headers: { Authorization: 'Bearer abcdef123456', 'Content-Type': 'application/json' },
        payload: '',
        response: '{"ok":true}',
      },
      {
        id: 'r2',
        projectId: project.id,
        method: 'POST',
        url: 'https://api.bssgroupbd.com/minmax/webhook',
        status: 500,
        mode: 'PROXY',
        latencyMs: 200,
        ts: '2026-12-28T19:41:00.000Z',
        headers: { 'x-webhook-secret': 'raw_wh_secret' },
        payload: '{"event":"test"}',
        response: 'error',
      },
      {
        id: 'r3',
        projectId: other.id,
        method: 'GET',
        url: 'https://api.bssgroupbd.com/health',
        status: 200,
        mode: 'LIVE',
        latencyMs: 40,
        ts: '2026-12-28T19:42:00.000Z',
        headers: {},
        payload: '',
        response: '{"ok":true}',
      },
    ],
    terminalLogs: [
      { ts: '2026-12-28T19:40:00.000Z', level: 'cmd', text: 'curl -H "Authorization: Bearer super_secret_987"' },
    ],
    errors: state.errors,
    webhookTestRuns: state.webhookTestRuns,
  });

  assert.equal(bundle.schemaVersion, '1.0');
  assert.equal(bundle.scope, 'project');
  assert.equal(bundle.project?.slug, project.slug);
  assert.equal('verifyToken' in (bundle.project || {}), false);
  assert.equal('webhookSecret' in (bundle.project || {}), false);

  assert.equal(bundle.requestHistory.length, 2);
  assert.equal(bundle.summary.requestCount, 2);
  assert.equal(bundle.summary.successCount, 1);
  assert.equal(bundle.summary.errorCount, 1);
  assert.equal(bundle.summary.successRatePct, 50);
  assert.equal(bundle.summary.avgLatencyMs, 150);

  const serialized = JSON.stringify(bundle);
  assert.ok(!serialized.includes('secret123'));
  assert.ok(!serialized.includes('abcdef123456'));
  assert.ok(!serialized.includes('raw_wh_secret'));
  assert.ok(!serialized.includes('super_secret_987'));
  assert.ok(!serialized.includes(project.verifyToken));
  assert.ok(!serialized.includes(project.webhookSecret));
});
