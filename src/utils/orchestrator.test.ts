import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCloudflareAgentSetupPrompt,
  buildWorkerProjectsForAccount,
  CLOUDFLARE_SECRETS_CHECKLIST,
  deriveAiDiagnoseUrl,
  ensureCloudflareAccounts,
  extractAccountErrorIngestTokensForSession,
  extractAccountTokensForSession,
  filterProjectsByCloudflareAccount,
  formatCommandErrorDiagnostic,
  isSafeGitRef,
  isSafeWorkflowFile,
  normalizeAiDiagnosis,
  parseOwnerRepo,
  resolveCommandTargetUrl,
  resolveEffectiveCommandGateway,
  resolveProjectCloudflareAccount,
  simulateOrchestratorAction,
  stripNonPersistedAccountTokens,
  validateCloudflareAccountDraft,
} from './orchestrator';
import { sanitizeBackup, generateCloudflareWorkerCode } from './bssLogic';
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

test('ensureCloudflareAccounts migrates legacy single-gateway state cleanly', () => {
  const migrated = ensureCloudflareAccounts(
    {
      commandGateway: {
        gatewayUrl: 'https://legacy.workers.dev/command',
        fallbackUrl: 'https://backup.workers.dev/command',
        useFallback: true,
        token: '',
        persistToken: false,
      },
    },
    {},
    'legacy-session-secret',
  );
  assert.equal(migrated.accounts.length, 1);
  assert.equal(migrated.defaultAccountId, 'cf_primary');
  assert.equal(migrated.accounts[0].gatewayUrl, 'https://legacy.workers.dev/command');
  assert.equal(migrated.accounts[0].fallbackUrl, 'https://backup.workers.dev/command');
  assert.equal(migrated.accounts[0].useFallback, true);
  assert.equal(migrated.accounts[0].token, 'legacy-session-secret');
});

test('resolveEffectiveCommandGateway isolates projects across multiple Cloudflare accounts', () => {
  const base = getDefaultState();
  const accounts = [
    {
      id: 'cf_primary',
      label: 'BSS Primary',
      gatewayUrl: 'https://api.bssgroupbd.com/command',
      fallbackUrl: '',
      useFallback: false,
      token: 'tok-primary',
      persistToken: false,
    },
    {
      id: 'cf_client_b',
      label: 'Client B',
      gatewayUrl: 'https://client-b.workers.dev/command',
      fallbackUrl: 'https://client-b-fb.workers.dev/command',
      useFallback: true,
      token: 'tok-client-b',
      persistToken: true,
    },
  ];
  const projA = { ...base.projects[0], cloudflareAccountId: 'cf_primary' };
  const projB = { ...base.projects[1], cloudflareAccountId: 'cf_client_b' };
  const projMissing = { ...base.projects[1], id: 'proj_x', cloudflareAccountId: 'cf_deleted' };

  const resA = resolveEffectiveCommandGateway(base.commandGateway, projA, accounts, 'cf_primary');
  assert.equal(resA.account?.id, 'cf_primary');
  assert.equal(resA.gateway.token, 'tok-primary');
  assert.equal(resA.isFallbackAccount, false);

  const resB = resolveEffectiveCommandGateway(base.commandGateway, projB, accounts, 'cf_primary');
  assert.equal(resB.account?.id, 'cf_client_b');
  assert.equal(resB.gateway.token, 'tok-client-b');
  assert.equal(resB.gateway.useFallback, true);
  assert.equal(resolveCommandTargetUrl(resB.gateway), 'https://client-b-fb.workers.dev/command');

  const resMissing = resolveEffectiveCommandGateway(base.commandGateway, projMissing, accounts, 'cf_primary');
  assert.equal(resMissing.account?.id, 'cf_primary');
  assert.equal(resMissing.isFallbackAccount, true);

  assert.equal(resolveProjectCloudflareAccount(null, accounts, 'cf_primary')?.id, 'cf_primary');
  assert.equal(filterProjectsByCloudflareAccount([projA, projB], 'cf_client_b', accounts, 'cf_primary').length, 1);
  assert.equal(buildWorkerProjectsForAccount([projA, { ...projB, archived: true }], 'cf_client_b', accounts, 'cf_primary').length, 0);
});

test('validateCloudflareAccountDraft enforces required fields, unique labels, and HTTPS URLs', () => {
  const existing = [
    {
      id: 'cf_primary',
      label: 'BSS Primary',
      gatewayUrl: 'https://api.bssgroupbd.com/command',
      fallbackUrl: '',
      useFallback: false,
      token: '',
      persistToken: false,
    },
  ];
  assert.ok(validateCloudflareAccountDraft({ label: '', gatewayUrl: 'https://a.workers.dev/command', fallbackUrl: '' }, 'cf_2', existing));
  assert.ok(validateCloudflareAccountDraft({ label: 'bss primary', gatewayUrl: 'https://a.workers.dev/command', fallbackUrl: '' }, 'cf_2', existing));
  assert.ok(validateCloudflareAccountDraft({ label: 'Worker B', gatewayUrl: 'http://insecure.workers.dev/command', fallbackUrl: '' }, 'cf_2', existing));
  assert.ok(validateCloudflareAccountDraft({ label: 'Worker B', gatewayUrl: 'https://a.workers.dev/command', fallbackUrl: 'ftp://bad.host' }, 'cf_2', existing));
  assert.equal(validateCloudflareAccountDraft({ label: 'Worker B', gatewayUrl: 'https://a.workers.dev/command', fallbackUrl: 'https://b.workers.dev/command' }, 'cf_2', existing), null);
});

test('token stripping and sanitizeBackup protect all Cloudflare account secrets', () => {
  const state = getDefaultState();
  state.cloudflareAccounts = [
    {
      id: 'cf_primary',
      label: 'Primary',
      gatewayUrl: 'https://api.bssgroupbd.com/command',
      fallbackUrl: '',
      useFallback: false,
      token: 'session-only-secret',
      errorIngestToken: 'session-only-error-ingest',
      persistToken: false,
    },
    {
      id: 'cf_saved',
      label: 'Saved',
      gatewayUrl: 'https://saved.workers.dev/command',
      fallbackUrl: '',
      useFallback: false,
      token: 'persisted-secret',
      errorIngestToken: 'persisted-error-ingest',
      persistToken: true,
    },
  ];

  const sessionMap = extractAccountTokensForSession(state.cloudflareAccounts);
  assert.deepEqual(sessionMap, { cf_primary: 'session-only-secret', cf_saved: 'persisted-secret' });

  const errorSessionMap = extractAccountErrorIngestTokensForSession(state.cloudflareAccounts);
  assert.deepEqual(errorSessionMap, {
    cf_primary: 'session-only-error-ingest',
    cf_saved: 'persisted-error-ingest',
  });

  const stripped = stripNonPersistedAccountTokens(state.cloudflareAccounts);
  assert.equal(stripped[0].token, '');
  assert.equal(stripped[0].errorIngestToken, '');
  assert.equal(stripped[1].token, 'persisted-secret');
  assert.equal(stripped[1].errorIngestToken, 'persisted-error-ingest');

  const hydrated = ensureCloudflareAccounts(
    {
      cloudflareAccounts: stripped,
      defaultCloudflareAccountId: 'cf_primary',
      commandGateway: state.commandGateway,
    },
    { cf_primary: 'rehydrated-cmd' },
    '',
    { cf_primary: 'rehydrated-err' },
  );
  assert.equal(hydrated.accounts[0].token, 'rehydrated-cmd');
  assert.equal(hydrated.accounts[0].errorIngestToken, 'rehydrated-err');
  assert.equal(hydrated.accounts[1].errorIngestToken, 'persisted-error-ingest');

  const backupClean = sanitizeBackup(state, true);
  assert.equal(backupClean.cloudflareAccounts[0].token, '');
  assert.equal(backupClean.cloudflareAccounts[0].errorIngestToken, '');
  assert.equal(backupClean.cloudflareAccounts[1].token, '');
  assert.equal(backupClean.cloudflareAccounts[1].errorIngestToken, '');
});

test('CLOUDFLARE_SECRETS_CHECKLIST includes strict CORS, error ingest token, and fail-closed webhook toggle', () => {
  const names = CLOUDFLARE_SECRETS_CHECKLIST.map(s => s.name);
  assert.ok(names.includes('ALLOWED_ORIGINS'));
  assert.ok(names.includes('ERROR_INGEST_TOKEN'));
  assert.ok(names.includes('ALLOW_UNSIGNED_WEBHOOKS'));
  const allowed = CLOUDFLARE_SECRETS_CHECKLIST.find(s => s.name === 'ALLOWED_ORIGINS');
  assert.ok(allowed?.description.includes('same-origin only'));
});

test('generateCloudflareWorkerCode enforces zero info leak, strict CORS, fail-closed webhooks, and valid JS syntax', () => {
  const projects = getDefaultState().projects.slice(0, 2);
  const code = generateCloudflareWorkerCode(projects, 'api.bssgroupbd.com');

  // Valid JavaScript syntax when converted from ES module default export
  const parseable = code.replace(/export\s+default\s+\{/, 'const _worker = {');
  assert.doesNotThrow(() => new Function(parseable));

  // Minimal health response & zero wildcard CORS
  assert.ok(code.includes('return jsonResponse({ ok: true }, 200, request, env);'));
  assert.ok(!code.includes('"Access-Control-Allow-Origin": allowOrigin'));
  assert.ok(!code.includes('|| "*"'));

  // Hardening primitives present
  for (const token of [
    'baseSecurityHeaders',
    'isDisallowedCrossOrigin',
    'readBoundedText',
    'isSafeExternalHttpsTarget',
    'redirect: "manual"',
    'ERROR_INGEST_TOKEN',
    'ALLOW_UNSIGNED_WEBHOOKS',
    'LOGS_KV',
    'env.ASSETS',
    'timingSafeEqualStr',
    'private, max-age=31536000, immutable',
  ]) {
    assert.ok(code.includes(token), `Expected generated worker to include "${token}"`);
  }
});

test('buildCloudflareAgentSetupPrompt includes all 5 numbered sections, host, email, and active slugs', () => {
  const prompt = buildCloudflareAgentSetupPrompt({
    domainHost: 'api.bssgroupbd.com',
    adminEmail: 'admin@example.com',
    projectSlugs: ['minmax', 'bss'],
  });
  for (const section of ['1. ', '2. ', '3. ', '4. ', '5. ']) {
    assert.ok(prompt.includes(section), `Missing section "${section}"`);
  }
  assert.ok(prompt.includes('https://api.bssgroupbd.com'));
  assert.ok(prompt.includes('admin@example.com'));
  assert.ok(prompt.includes('minmax, bss'));
  assert.ok(prompt.includes('LOGS_KV'));
  assert.ok(prompt.includes('env.ASSETS'));
});

