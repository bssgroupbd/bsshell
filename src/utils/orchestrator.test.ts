import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveAiDiagnoseUrl,
  formatCommandErrorDiagnostic,
  isSafeGitRef,
  isSafeWorkflowFile,
  normalizeAiDiagnosis,
  parseOwnerRepo,
  resolveCommandTargetUrl,
  simulateOrchestratorAction,
  CLOUDFLARE_SECRETS_CHECKLIST,
} from './orchestrator';
import { getDefaultState } from '../data/seed';

test('resolveCommandTargetUrl switches to fallback only when configured and enabled', () => {
  assert.equal(
    resolveCommandTargetUrl({ gatewayUrl: 'https://api.bssgroupbd.com/command', fallbackUrl: '', useFallback: true }),
    'https://api.bssgroupbd.com/command',
  );
  assert.equal(
    resolveCommandTargetUrl({
      gatewayUrl: 'https://api.bssgroupbd.com/command',
      fallbackUrl: 'https://my-worker.workers.dev/command',
      useFallback: false,
    }),
    'https://api.bssgroupbd.com/command',
  );
  assert.equal(
    resolveCommandTargetUrl({
      gatewayUrl: 'https://api.bssgroupbd.com/command',
      fallbackUrl: 'https://my-worker.workers.dev/command',
      useFallback: true,
    }),
    'https://my-worker.workers.dev/command',
  );
});

test('parseOwnerRepo validates owner/repo slugs and GitHub URLs safely', () => {
  assert.deepEqual(parseOwnerRepo('bssgroupbd/minmax-family'), { owner: 'bssgroupbd', repo: 'minmax-family' });
  assert.deepEqual(parseOwnerRepo('https://github.com/bssgroupbd/bss-core.git'), { owner: 'bssgroupbd', repo: 'bss-core' });
  assert.equal(parseOwnerRepo('https://evil.com/org/repo'), null);
  assert.equal(parseOwnerRepo('../../etc/passwd'), null);
  assert.equal(parseOwnerRepo('onlyonepart'), null);
  assert.equal(parseOwnerRepo(''), null);
});

test('isSafeWorkflowFile and isSafeGitRef reject traversal and invalid names', () => {
  assert.equal(isSafeWorkflowFile('deploy.yml'), true);
  assert.equal(isSafeWorkflowFile('ci-build.yaml'), true);
  assert.equal(isSafeWorkflowFile('../secret.yml'), false);
  assert.equal(isSafeWorkflowFile('deploy.sh'), false);

  assert.equal(isSafeGitRef('main'), true);
  assert.equal(isSafeGitRef('release/v2.0'), true);
  assert.equal(isSafeGitRef('main..HEAD'), false);
  assert.equal(isSafeGitRef('main;rm -rf /'), false);
});

test('deriveAiDiagnoseUrl maps primary and custom command endpoints', () => {
  assert.equal(deriveAiDiagnoseUrl('https://api.bssgroupbd.com/command'), 'https://api.bssgroupbd.com/ai/diagnose');
  assert.equal(
    deriveAiDiagnoseUrl('https://custom-worker.example.workers.dev/command/'),
    'https://custom-worker.example.workers.dev/ai/diagnose',
  );
  assert.equal(deriveAiDiagnoseUrl(''), 'https://api.bssgroupbd.com/ai/diagnose');
});

test('formatCommandErrorDiagnostic returns human-readable hints for HTTP and CORS failures', () => {
  assert.ok(formatCommandErrorDiagnostic(401).includes('COMMAND_TOKEN'));
  assert.ok(formatCommandErrorDiagnostic(403).includes('fine-grained GitHub PAT'));
  assert.ok(formatCommandErrorDiagnostic(404).includes('Not Found'));
  assert.ok(formatCommandErrorDiagnostic(429).includes('Rate Limited'));
  assert.ok(formatCommandErrorDiagnostic(500).includes('Server Error'));
  assert.ok(formatCommandErrorDiagnostic(0).includes('CORS'));
});

test('simulateOrchestratorAction returns expected contracts for all 5 actions', () => {
  const project = getDefaultState().projects[0];

  const issue = simulateOrchestratorAction({
    action: 'gh-issue',
    project,
    payload: { title: 'Fix preflight', body: 'OPTIONS 405' },
    autoAlert: true,
  });
  assert.equal(issue.status, 201);
  assert.ok(String((issue.body.issue as { html_url: string }).html_url).includes('/issues/'));

  const runs = simulateOrchestratorAction({ action: 'gh-runs', project, payload: {}, autoAlert: false });
  assert.equal(runs.status, 200);
  assert.equal((runs.body.runs as unknown[]).length, 5);

  const dispatch = simulateOrchestratorAction({
    action: 'gh-dispatch',
    project,
    payload: { workflow: 'deploy.yml', ref: 'staging' },
    autoAlert: true,
  });
  assert.equal(dispatch.status, 204);
  assert.equal(dispatch.body.ref, 'staging');

  const alert = simulateOrchestratorAction({ action: 'alert', project, payload: { message: 'Deploy done' }, autoAlert: false });
  assert.equal(alert.status, 200);

  const diag = simulateOrchestratorAction({
    action: 'diagnose',
    project,
    payload: { errorLog: 'CORS preflight blocked' },
    autoAlert: false,
  });
  const normalized = normalizeAiDiagnosis(diag.body);
  assert.ok(normalized);
  assert.equal(normalized.severity, 'critical');
  assert.ok(normalized.patchStrategy.length >= 2);
});

test('CLOUDFLARE_SECRETS_CHECKLIST recommends fine-grained GitHub PAT permissions', () => {
  const gh = CLOUDFLARE_SECRETS_CHECKLIST.find(s => s.name === 'GITHUB_TOKEN');
  assert.ok(gh);
  assert.ok(gh.scopeNote.includes('issues: write'));
  assert.ok(gh.scopeNote.includes('actions: write'));
});
