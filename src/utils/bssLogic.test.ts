import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slugify,
  sanitizeExternalUrl,
  maskHeaders,
  contrastRatio,
  evaluateWcag,
  analyzeBug,
  generateCloudflareWorkerCode,
  sanitizeBackup,
} from './bssLogic';
import { getDefaultState } from '../data/seed';

test('slugify normalizes project names into clean route slugs', () => {
  assert.equal(slugify('BSS Inventory Hub!'), 'bss-inventory-hub');
  assert.equal(slugify('  --MinMax 2026--  '), 'minmax-2026');
  assert.equal(slugify(''), 'project');
});

test('sanitizeExternalUrl blocks javascript and data schemes', () => {
  assert.equal(sanitizeExternalUrl('https://github.com/org/repo'), 'https://github.com/org/repo');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalUrl('not-a-url'), null);
});

test('maskHeaders redacts secrets and authorization tokens', () => {
  const masked = maskHeaders({
    'Content-Type': 'application/json',
    'x-webhook-secret': 'super-secret',
    Authorization: 'Bearer abc123',
    'X-Verify-Token': 'tok',
  });
  assert.equal(masked['Content-Type'], 'application/json');
  assert.equal(masked['x-webhook-secret'], '••••••••');
  assert.equal(masked.Authorization, '••••••••');
  assert.equal(masked['X-Verify-Token'], '••••••••');
});

test('contrastRatio and evaluateWcag compute accurate AA/AAA passes', () => {
  const high = contrastRatio('#FFFFFF', '#000000');
  assert.equal(Math.round(high), 21);
  assert.deepEqual(evaluateWcag(high), {
    aaNormal: true,
    aaLarge: true,
    aaaNormal: true,
    aaaLarge: true,
  });

  const low = contrastRatio('#777777', '#888888');
  assert.equal(evaluateWcag(low).aaNormal, false);
});

test('analyzeBug detects CORS and null dereference patterns', () => {
  const state = getDefaultState();
  const res = analyzeBug(
    {
      ...state.advisorDraft,
      issueType: 'CORS / Webhook Failure',
      errorLog: "No 'Access-Control-Allow-Origin' header. Cannot read properties of undefined (reading 'customer_id')",
    },
    state.projects[0],
  );
  assert.ok(res.findings.some(f => /CORS/i.test(f)));
  assert.ok(res.findings.some(f => /property dereference/i.test(f)));
  assert.ok(res.aiStudioPrompt.includes('minmax'));
});

test('generateCloudflareWorkerCode includes active projects and excludes archived ones', () => {
  const state = getDefaultState();
  state.projects.push({
    ...state.projects[0],
    id: 'proj_arch',
    name: 'Legacy',
    slug: 'legacy-app',
    archived: true,
  });
  const code = generateCloudflareWorkerCode(state.projects);
  assert.ok(code.includes('"minmax"'));
  assert.ok(code.includes('"bss"'));
  assert.ok(!code.includes('"legacy-app"'));
});

test('sanitizeBackup strips tokens and secrets when requested', () => {
  const state = getDefaultState();
  state.projects[0].webhookSecret = 'live_secret_value';
  const cleaned = sanitizeBackup(state, true);
  assert.equal(cleaned.projects[0].webhookSecret, '');
  assert.equal(cleaned.projects[0].verifyToken, '');
  assert.equal(cleaned.webhookBuilder.customHeaders.length, 0);
  // Original state stays intact
  assert.equal(state.projects[0].webhookSecret, 'live_secret_value');
});
