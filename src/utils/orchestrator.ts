import type {
  AiDiagnosisResponse,
  AiDiagnosisSeverity,
  CloudflareAccountProfile,
  CommandGatewaySettings,
  Project,
} from '../types';

export const DEFAULT_COMMAND_URL = 'https://api.bssgroupbd.com/command';
export const COMMAND_TOKEN_SESSION_KEY = 'bssshell_command_token_session_v1';
export const CF_ACCOUNT_TOKENS_SESSION_KEY = 'bssshell_cf_account_tokens_v1';
export const CF_ERROR_INGEST_TOKENS_SESSION_KEY = 'bssshell_cf_error_ingest_tokens_v1';
export const DEFAULT_CF_ACCOUNT_ID = 'cf_primary';

export type OrchestratorAction = 'gh-issue' | 'gh-runs' | 'gh-dispatch' | 'alert' | 'diagnose';

export interface CloudflareSecretSpec {
  name: string;
  required: boolean;
  group: 'Core Auth' | 'GitHub Actions' | 'Alerts' | 'AI Debugger';
  description: string;
  scopeNote: string;
}

export const CLOUDFLARE_SECRETS_CHECKLIST: CloudflareSecretSpec[] = [
  {
    name: 'COMMAND_TOKEN',
    required: true,
    group: 'Core Auth',
    description: 'Shared bearer secret checked on every /command and /ai/diagnose request.',
    scopeNote: 'Generate with 32+ random bytes (e.g. openssl rand -hex 32). Never commit to git.',
  },
  {
    name: 'GITHUB_TOKEN',
    required: true,
    group: 'GitHub Actions',
    description: 'Used by the Worker to open issues, read recent runs, and dispatch workflows.',
    scopeNote: 'Use a fine-grained PAT scoped strictly to issues: write and actions: write on target repos — never broad classic admin:* tokens.',
  },
  {
    name: 'GEMINI_API_KEY',
    required: true,
    group: 'AI Debugger',
    description: 'Server-side Gemini API key used by POST /ai/diagnose to return structured JSON fixes.',
    scopeNote: 'Keep strictly inside Cloudflare Secrets — never expose in browser code or VITE_* env vars.',
  },
  {
    name: 'GEMINI_MODEL',
    required: false,
    group: 'AI Debugger',
    description: 'Optional model override for /ai/diagnose (defaults to gemini-2.5-flash).',
    scopeNote: 'Leave unset to use the recommended default model.',
  },
  {
    name: 'TELEGRAM_BOT_TOKEN',
    required: false,
    group: 'Alerts',
    description: 'Bot token from @BotFather for instant alerts and failure notifications.',
    scopeNote: 'Pair with TELEGRAM_CHAT_ID. Leave unset to disable Telegram delivery.',
  },
  {
    name: 'TELEGRAM_CHAT_ID',
    required: false,
    group: 'Alerts',
    description: 'Target chat, group, or channel ID receiving BSSShell command alerts.',
    scopeNote: 'Numeric ID (negative for groups/channels).',
  },
  {
    name: 'WHATSAPP_TOKEN',
    required: false,
    group: 'Alerts',
    description: 'Optional Meta WhatsApp Cloud API permanent access token.',
    scopeNote: 'Requires WHATSAPP_PHONE_ID and WHATSAPP_TO to enable WhatsApp alerts.',
  },
  {
    name: 'WHATSAPP_PHONE_ID',
    required: false,
    group: 'Alerts',
    description: 'Meta WhatsApp Business phone number ID used in the send endpoint.',
    scopeNote: 'Found in Meta Developers → WhatsApp → API Setup.',
  },
  {
    name: 'WHATSAPP_TO',
    required: false,
    group: 'Alerts',
    description: 'Destination WhatsApp number in international format (no + sign).',
    scopeNote: 'Example: 8801700000000',
  },
  {
    name: 'ALLOWED_ORIGINS',
    required: false,
    group: 'Core Auth',
    description: 'Comma-separated exact origins allowed for cross-origin browser calls (empty = same-origin only).',
    scopeNote: 'Add your BSSShell panel URL if hosted on a separate domain. Wildcard * is disabled on auth routes.',
  },
  {
    name: 'ERROR_INGEST_TOKEN',
    required: false,
    group: 'Core Auth',
    description: 'Optional dedicated Bearer token for POST /errors so client apps never share COMMAND_TOKEN.',
    scopeNote: 'Rotate independently from COMMAND_TOKEN. Falls back to COMMAND_TOKEN if unset.',
  },
  {
    name: 'ALLOW_UNSIGNED_WEBHOOKS',
    required: false,
    group: 'Core Auth',
    description: 'Leave unset (recommended). Setting to "true" disables fail-closed secret checks on POST webhooks.',
    scopeNote: 'Only use temporarily during initial provider handshake debugging.',
  },
];

export function parseOwnerRepo(raw: string | undefined | null): { owner: string; repo: string } | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  let candidate = input;
  if (/^https?:\/\//i.test(input)) {
    try {
      const parsed = new URL(input);
      if (!/(^|\.)github\.com$/i.test(parsed.hostname)) return null;
      candidate = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
    } catch {
      return null;
    }
  }

  candidate = candidate.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  const parts = candidate.split('/');
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!/^[a-zA-Z0-9._-]+$/.test(owner) || !/^[a-zA-Z0-9._-]+$/.test(repo)) return null;
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

export function isSafeWorkflowFile(raw: string | undefined | null): boolean {
  const file = String(raw || '').trim();
  if (!file || file.includes('..') || file.includes('/') || file.includes('\\')) return false;
  return /^[a-zA-Z0-9._-]+\.(ya?ml)$/i.test(file);
}

export function isSafeGitRef(raw: string | undefined | null): boolean {
  const ref = String(raw || '').trim();
  if (!ref || ref.length > 120 || ref.includes('..')) return false;
  return /^[a-zA-Z0-9._/-]+$/.test(ref);
}

export function resolveCommandTargetUrl(settings: {
  gatewayUrl: string;
  fallbackUrl?: string;
  useFallback?: boolean;
}): string {
  const fb = String(settings.fallbackUrl || '').trim();
  if (settings.useFallback && fb) {
    return fb;
  }
  return String(settings.gatewayUrl || '').trim() || DEFAULT_COMMAND_URL;
}

export function deriveAiDiagnoseUrl(commandGatewayUrl: string): string {
  const trimmed = String(commandGatewayUrl || '').trim();
  if (!trimmed) return 'https://api.bssgroupbd.com/ai/diagnose';
  try {
    const parsed = new URL(trimmed);
    const basePath = parsed.pathname.replace(/\/command\/?$/i, '').replace(/\/+$/, '');
    parsed.pathname = `${basePath}/ai/diagnose`;
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return 'https://api.bssgroupbd.com/ai/diagnose';
  }
}

export function formatCommandErrorDiagnostic(status: number, detail = ''): string {
  const extra = detail ? ` — ${detail}` : '';
  if (status === 401) {
    return `HTTP 401 Unauthorized: Command Bearer Token missing or rejected by the Worker${extra}. Check Command Gateway Settings and verify env.COMMAND_TOKEN.`;
  }
  if (status === 403) {
    return `HTTP 403 Forbidden: Token lacks required permission${extra}. Ensure your fine-grained GitHub PAT has issues: write and actions: write on the target repo.`;
  }
  if (status === 404) {
    return `HTTP 404 Not Found: Route, repository, or workflow file was not found${extra}. Verify GitHub Repo (owner/repo), workflow filename, and Worker deployment.`;
  }
  if (status === 429) {
    return `HTTP 429 Rate Limited: Upstream API rate limit reached${extra}. Wait a moment before retrying.`;
  }
  if (status >= 500) {
    return `HTTP ${status} Server Error: Worker or upstream API failed${extra}. Inspect Cloudflare Worker logs and confirm required secrets are set.`;
  }
  if (status === 0) {
    return `Network / CORS Failure: Browser could not reach the Worker${extra}. Confirm OPTIONS preflight returns 204 with Access-Control-Allow-Origin and Authorization in Allow-Headers.`;
  }
  return `HTTP ${status}${extra}`;
}

function toSeverity(raw: unknown): AiDiagnosisSeverity {
  const val = String(raw || '').toLowerCase();
  if (val === 'critical' || val === 'high') return 'critical';
  if (val === 'warning' || val === 'medium') return 'warning';
  if (val === 'info' || val === 'low') return 'info';
  return 'error';
}

export function normalizeAiDiagnosis(raw: unknown): AiDiagnosisResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const root = obj.diagnosis && typeof obj.diagnosis === 'object' ? (obj.diagnosis as Record<string, unknown>) : obj;

  const rootCause = typeof root.rootCause === 'string' ? root.rootCause.trim() : '';
  if (!rootCause) return null;

  const patchStrategyRaw = root.patchStrategy;
  let patchStrategy: string[] = [];
  if (Array.isArray(patchStrategyRaw)) {
    patchStrategy = patchStrategyRaw.map(s => String(s || '').trim()).filter(Boolean);
  } else if (typeof patchStrategyRaw === 'string' && patchStrategyRaw.trim()) {
    patchStrategy = patchStrategyRaw
      .split(/\n+/)
      .map(s => s.replace(/^[-*\d.)\s]+/, '').trim())
      .filter(Boolean);
  }

  return {
    rootCause,
    severity: toSeverity(root.severity),
    patchStrategy: patchStrategy.length ? patchStrategy : ['Apply a narrow guard clause at the failing boundary and verify.'],
    fixedSnippet: typeof root.fixedSnippet === 'string' ? root.fixedSnippet : '',
    aiStudioPrompt: typeof root.aiStudioPrompt === 'string' ? root.aiStudioPrompt : '',
  };
}

export function simulateOrchestratorAction({
  action,
  project,
  payload,
  autoAlert,
}: {
  action: OrchestratorAction;
  project: Project | null;
  payload: Record<string, unknown>;
  autoAlert: boolean;
}): { status: number; body: Record<string, unknown> } {
  const repoObj = parseOwnerRepo(project?.githubRepo || project?.githubUrl) || {
    owner: 'bssgroupbd',
    repo: project?.slug || 'core',
  };
  const repoFull = `${repoObj.owner}/${repoObj.repo}`;
  const now = new Date().toISOString();

  if (action === 'gh-issue') {
    const num = 100 + Math.floor(Math.random() * 80);
    const title = String(payload.title || 'Untitled issue');
    const url = `https://github.com/${repoFull}/issues/${num}`;
    return {
      status: 201,
      body: {
        ok: true,
        simulated: true,
        action,
        repo: repoFull,
        issue: {
          number: num,
          title,
          state: 'open',
          html_url: url,
          created_at: now,
        },
        alertSent: autoAlert ? ['telegram (simulated)'] : [],
      },
    };
  }

  if (action === 'gh-runs') {
    const workflow = project?.defaultWorkflow || 'deploy.yml';
    const runs = [
      {
        id: 9410281,
        name: workflow,
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        commit: 'feat: add webhook unit tests and sparklines',
        updated_at: now,
        html_url: `https://github.com/${repoFull}/actions/runs/9410281`,
      },
      {
        id: 9408114,
        name: workflow,
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        commit: 'fix: handle OPTIONS preflight CORS headers',
        updated_at: new Date(Date.now() - 3600_000).toISOString(),
        html_url: `https://github.com/${repoFull}/actions/runs/9408114`,
      },
      {
        id: 9405330,
        name: workflow,
        status: 'completed',
        conclusion: 'failure',
        branch: 'staging',
        commit: 'chore: test secret mismatch alert hook',
        updated_at: new Date(Date.now() - 7200_000).toISOString(),
        html_url: `https://github.com/${repoFull}/actions/runs/9405330`,
      },
      {
        id: 9402019,
        name: workflow,
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        commit: 'refactor: tighten gateway route map',
        updated_at: new Date(Date.now() - 18000_000).toISOString(),
        html_url: `https://github.com/${repoFull}/actions/runs/9402019`,
      },
      {
        id: 9399450,
        name: workflow,
        status: 'completed',
        conclusion: 'success',
        branch: 'main',
        commit: 'init: deploy api.bssgroupbd.com worker',
        updated_at: new Date(Date.now() - 86400_000).toISOString(),
        html_url: `https://github.com/${repoFull}/actions/runs/9399450`,
      },
    ];
    return {
      status: 200,
      body: { ok: true, simulated: true, action, repo: repoFull, runs },
    };
  }

  if (action === 'gh-dispatch') {
    const workflow = String(payload.workflow || project?.defaultWorkflow || 'deploy.yml');
    const ref = String(payload.ref || 'main');
    return {
      status: 204,
      body: {
        ok: true,
        simulated: true,
        action,
        repo: repoFull,
        workflow,
        ref,
        dispatchedAt: now,
        actions_url: `https://github.com/${repoFull}/actions/workflows/${workflow}`,
        alertSent: autoAlert ? ['telegram (simulated)'] : [],
      },
    };
  }

  if (action === 'alert') {
    const message = String(payload.message || '');
    return {
      status: 200,
      body: {
        ok: true,
        simulated: true,
        action,
        message,
        delivered: {
          telegram: { ok: true, mode: 'simulated' },
          whatsapp: { ok: false, skipped: 'WHATSAPP_TOKEN not configured in dry-run' },
        },
        sentAt: now,
      },
    };
  }

  // diagnose
  const errText = String(payload.errorLog || payload.error || 'Unknown runtime error').trim();
  const isCors = /cors|preflight|options|access-control/i.test(errText);
  const isAuth = /401|403|unauthorized|secret|token/i.test(errText);
  const rootCause = isCors
    ? 'Missing CORS headers on OPTIONS preflight or error response from the Worker endpoint.'
    : isAuth
      ? 'Bearer token or webhook secret did not match the server environment secret.'
      : `Unhandled exception or invalid boundary payload detected in ${project?.name || 'active project'}: ${errText.slice(0, 120)}`;
  const severity: AiDiagnosisSeverity = isAuth || isCors ? 'critical' : 'error';
  const patchStrategy = isCors
    ? [
        'Handle OPTIONS preflight at the top of fetch() returning HTTP 204 with corsHeaders(request).',
        'Include Authorization and x-webhook-secret in Access-Control-Allow-Headers.',
        'Attach corsHeaders(request) to all JSON error responses (401/403/404/500).',
      ]
    : isAuth
      ? [
          'Verify env.COMMAND_TOKEN matches the Bearer token configured in Command Gateway Settings.',
          'Trim whitespace from secrets stored in Cloudflare Worker Secrets.',
          'Return HTTP 401 with a JSON diagnostic message without echoing the expected secret.',
        ]
      : [
          'Add optional chaining and payload validation at the failing entry point.',
          'Wrap upstream fetch() calls with explicit status checks and error context.',
          'Re-run the webhook unit test suite to verify the regression is fixed.',
        ];
  const fixedSnippet = isCors
    ? `if (request.method === "OPTIONS") {\n  return new Response(null, { status: 204, headers: corsHeaders(request) });\n}`
    : isAuth
      ? `const auth = request.headers.get("Authorization") || "";\nif (auth !== \`Bearer \${env.COMMAND_TOKEN}\`) {\n  return jsonResponse({ ok: false, error: "Unauthorized" }, 401, request);\n}`
      : `const payload = await request.json().catch(() => null);\nif (!payload || typeof payload !== "object") {\n  return jsonResponse({ ok: false, error: "Invalid JSON payload" }, 400, request);\n}`;
  const aiStudioPrompt = `Fix the following ${severity.toUpperCase()} issue in ${project?.name || 'BSSShell Project'} (${repoFull}):\n\nError:\n${errText}\n\nRoot cause: ${rootCause}\n\nPatch strategy:\n${patchStrategy.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nKeep Light/Dark theme parity, mobile 360px layout, and server-side secrets intact.`;

  return {
    status: 200,
    body: {
      ok: true,
      simulated: true,
      action,
      diagnosis: {
        rootCause,
        severity,
        patchStrategy,
        fixedSnippet,
        aiStudioPrompt,
      },
      alertSent: autoAlert ? ['telegram (simulated)'] : [],
    },
  };
}

export function formatOrchestratorTerminalOutput(
  action: OrchestratorAction,
  body: Record<string, unknown>,
  status: number,
  latencyMs: number,
  modeLabel: string,
): string {
  const header = `[${modeLabel}] HTTP ${status} · ${latencyMs}ms`;

  if (action === 'gh-issue' && body.issue && typeof body.issue === 'object') {
    const issue = body.issue as Record<string, unknown>;
    return [
      `${header} — GitHub Issue created`,
      `  #${issue.number}: ${issue.title}`,
      `  URL: ${issue.html_url}`,
    ].join('\n');
  }

  if (action === 'gh-runs' && Array.isArray(body.runs)) {
    const runs = body.runs as Array<Record<string, unknown>>;
    const lines = runs.slice(0, 5).map(r => {
      const concl = r.conclusion || r.status || 'pending';
      return `  [${String(concl).toUpperCase().padEnd(9)}] ${r.branch || 'main'} — ${String(r.commit || r.name || '').slice(0, 60)}\n              ${r.html_url || ''}`;
    });
    return [`${header} — Latest ${runs.length} GitHub Actions runs (${body.repo || ''})`, ...lines].join('\n');
  }

  if (action === 'gh-dispatch') {
    return [
      `${header} — Workflow dispatched`,
      `  Repo:     ${body.repo || ''}`,
      `  Workflow: ${body.workflow || ''} (ref: ${body.ref || 'main'})`,
      body.actions_url ? `  URL:      ${body.actions_url}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (action === 'alert') {
    const delivered = (body.delivered || {}) as Record<string, { ok?: boolean; mode?: string; skipped?: string }>;
    const tg = delivered.telegram?.ok ? `sent (${delivered.telegram.mode || 'live'})` : delivered.telegram?.skipped || 'skipped';
    const wa = delivered.whatsapp?.ok ? `sent (${delivered.whatsapp.mode || 'live'})` : delivered.whatsapp?.skipped || 'skipped';
    return [
      `${header} — Alert dispatched`,
      `  Telegram: ${tg}`,
      `  WhatsApp: ${wa}`,
      `  Message:  ${body.message || ''}`,
    ].join('\n');
  }

  if (action === 'diagnose') {
    const diag = normalizeAiDiagnosis(body);
    if (diag) {
      return [
        `${header} — AI Diagnosis [${diag.severity.toUpperCase()}]`,
        `  Root cause: ${diag.rootCause}`,
        `  Patch steps:`,
        ...diag.patchStrategy.map((s, i) => `    ${i + 1}. ${s}`),
        diag.fixedSnippet ? `  Suggested snippet:\n${diag.fixedSnippet.split('\n').map(l => `    ${l}`).join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
  }

  return `${header}\n${JSON.stringify(body, null, 2).slice(0, 800)}`;
}

export function getUrlHost(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).host;
  } catch {
    return trimmed;
  }
}

export function isValidHttpsUrl(raw: string | undefined | null): boolean {
  const trimmed = String(raw || '').trim();
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function createDefaultCloudflareAccount(
  legacy?: Partial<CommandGatewaySettings>,
): CloudflareAccountProfile {
  return {
    id: DEFAULT_CF_ACCOUNT_ID,
    label: 'BSS Primary',
    accountHint: getUrlHost(legacy?.gatewayUrl || DEFAULT_COMMAND_URL),
    gatewayUrl: String(legacy?.gatewayUrl || '').trim() || DEFAULT_COMMAND_URL,
    fallbackUrl: String(legacy?.fallbackUrl || '').trim(),
    useFallback: Boolean(legacy?.useFallback && legacy?.fallbackUrl?.trim()),
    token: String(legacy?.token || '').trim(),
    errorIngestToken: '',
    persistToken: Boolean(legacy?.persistToken),
  };
}

export function ensureCloudflareAccounts(
  source: {
    cloudflareAccounts?: CloudflareAccountProfile[];
    defaultCloudflareAccountId?: string;
    commandGateway: Partial<CommandGatewaySettings>;
  },
  sessionTokenMap: Record<string, string> = {},
  legacySessionToken = '',
  sessionErrorIngestTokenMap: Record<string, string> = {},
): { accounts: CloudflareAccountProfile[]; defaultAccountId: string } {
  const rawList = Array.isArray(source.cloudflareAccounts) ? source.cloudflareAccounts : [];
  if (rawList.length === 0) {
    const fallbackProfile = createDefaultCloudflareAccount({
      ...source.commandGateway,
      token:
        source.commandGateway.persistToken && source.commandGateway.token
          ? source.commandGateway.token
          : sessionTokenMap[DEFAULT_CF_ACCOUNT_ID] || legacySessionToken || '',
    });
    fallbackProfile.errorIngestToken = String(sessionErrorIngestTokenMap[DEFAULT_CF_ACCOUNT_ID] || '').trim();
    return { accounts: [fallbackProfile], defaultAccountId: fallbackProfile.id };
  }

  const seenIds = new Set<string>();
  const normalized: CloudflareAccountProfile[] = rawList
    .filter(item => item && typeof item === 'object' && String(item.id || '').trim())
    .map(item => {
      const id = String(item.id).trim();
      const gatewayUrl = String(item.gatewayUrl || '').trim() || DEFAULT_COMMAND_URL;
      const fallbackUrl = String(item.fallbackUrl || '').trim();
      const persistToken = Boolean(item.persistToken);
      const token =
        persistToken && item.token
          ? String(item.token).trim()
          : String(sessionTokenMap[id] || (id === DEFAULT_CF_ACCOUNT_ID ? legacySessionToken : '') || '').trim();
      const errorIngestToken =
        persistToken && item.errorIngestToken
          ? String(item.errorIngestToken).trim()
          : String(sessionErrorIngestTokenMap[id] || '').trim();
      return {
        id,
        label: String(item.label || '').trim() || getUrlHost(gatewayUrl) || 'Cloudflare Account',
        accountHint: String(item.accountHint || '').trim(),
        gatewayUrl,
        fallbackUrl,
        useFallback: Boolean(item.useFallback && fallbackUrl),
        token,
        errorIngestToken,
        persistToken,
      };
    })
    .filter(item => {
      if (seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    });

  if (normalized.length === 0) {
    const fallbackProfile = createDefaultCloudflareAccount(source.commandGateway);
    return { accounts: [fallbackProfile], defaultAccountId: fallbackProfile.id };
  }

  const candidateDefault = String(source.defaultCloudflareAccountId || '').trim();
  const defaultAccountId = normalized.some(a => a.id === candidateDefault) ? candidateDefault : normalized[0].id;
  return { accounts: normalized, defaultAccountId };
}

export function resolveProjectCloudflareAccount(
  project: Project | null,
  accounts: CloudflareAccountProfile[],
  defaultAccountId: string,
): CloudflareAccountProfile | null {
  if (!accounts.length) return null;
  if (project?.cloudflareAccountId) {
    const matched = accounts.find(a => a.id === project.cloudflareAccountId);
    if (matched) return matched;
  }
  return accounts.find(a => a.id === defaultAccountId) || accounts[0] || null;
}

export function resolveEffectiveCommandGateway(
  base: CommandGatewaySettings,
  project: Project | null,
  accounts: CloudflareAccountProfile[],
  defaultAccountId: string,
): { gateway: CommandGatewaySettings; account: CloudflareAccountProfile | null; isFallbackAccount: boolean } {
  const account = resolveProjectCloudflareAccount(project, accounts, defaultAccountId);
  if (!account) {
    return { gateway: base, account: null, isFallbackAccount: false };
  }
  const hasExplicit = Boolean(project?.cloudflareAccountId && accounts.some(a => a.id === project.cloudflareAccountId));
  return {
    account,
    isFallbackAccount: !hasExplicit && Boolean(project?.cloudflareAccountId),
    gateway: {
      gatewayUrl: account.gatewayUrl || DEFAULT_COMMAND_URL,
      fallbackUrl: account.fallbackUrl || '',
      useFallback: Boolean(account.useFallback && account.fallbackUrl?.trim()),
      token: account.token || '',
      persistToken: Boolean(account.persistToken),
      simulateMode: base.simulateMode,
      autoAlert: base.autoAlert,
    },
  };
}

export function validateCloudflareAccountDraft(
  draft: { label: string; gatewayUrl: string; fallbackUrl: string },
  existingId: string | null,
  existingAccounts: CloudflareAccountProfile[],
): string | null {
  const label = draft.label.trim();
  if (!label) return 'Account label is required';
  const duplicate = existingAccounts.find(
    a => a.id !== existingId && a.label.trim().toLowerCase() === label.toLowerCase(),
  );
  if (duplicate) return `Account label "${label}" is already in use`;
  const primary = draft.gatewayUrl.trim();
  if (!isValidHttpsUrl(primary)) return 'Command Gateway URL must be a valid https:// URL';
  const fallback = draft.fallbackUrl.trim();
  if (fallback && !isValidHttpsUrl(fallback)) return 'Fallback Worker URL must be a valid https:// URL';
  return null;
}

export function extractAccountTokensForSession(accounts: CloudflareAccountProfile[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const acc of accounts) {
    if (acc.token?.trim()) {
      map[acc.id] = acc.token.trim();
    }
  }
  return map;
}

export function extractAccountErrorIngestTokensForSession(
  accounts: CloudflareAccountProfile[],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const acc of accounts) {
    if (acc.errorIngestToken?.trim()) {
      map[acc.id] = acc.errorIngestToken.trim();
    }
  }
  return map;
}

export function stripNonPersistedAccountTokens(accounts: CloudflareAccountProfile[]): CloudflareAccountProfile[] {
  return accounts.map(acc => (acc.persistToken ? acc : { ...acc, token: '', errorIngestToken: '' }));
}

export function filterProjectsByCloudflareAccount(
  projects: Project[],
  accountFilter: string,
  accounts: CloudflareAccountProfile[],
  defaultAccountId: string,
): Project[] {
  if (!accountFilter || accountFilter === 'all') return projects;
  return projects.filter(p => {
    const resolved = resolveProjectCloudflareAccount(p, accounts, defaultAccountId);
    return resolved?.id === accountFilter;
  });
}

export function buildWorkerProjectsForAccount(
  projects: Project[],
  accountFilter: string,
  accounts: CloudflareAccountProfile[],
  defaultAccountId: string,
): Project[] {
  const active = projects.filter(p => !p.archived);
  return filterProjectsByCloudflareAccount(active, accountFilter, accounts, defaultAccountId);
}

export function buildCloudflareAgentSetupPrompt({
  domainHost = 'api.bssgroupbd.com',
  adminEmail = '<YOUR_ADMIN_EMAIL>',
  projectSlugs = ['minmax', 'bss'],
}: {
  domainHost?: string;
  adminEmail?: string;
  projectSlugs?: string[];
}): string {
  const host = String(domainHost || '').trim() || 'api.bssgroupbd.com';
  const email = String(adminEmail || '').trim() || 'admin@example.com';
  const slugs = projectSlugs.length ? projectSlugs.join(', ') : 'core';
  return [
    `Configure and harden my Cloudflare Worker + Zero Trust Access setup for https://${host}:`,
    '',
    '1. Zero public info disclosure:',
    '   - Remove project lists, route tables, and service banners from public GET "/" and GET "/health".',
    '   - GET "/health" must return only {"ok": true} with HTTP 200.',
    '   - Unmatched routes and unauthenticated GET "/" (when no UI ASSETS binding is active) must return 404 {"ok": false, "error": "Not found"}.',
    '',
    '2. Serve BSSShell Panel securely behind Cloudflare Zero Trust Access (same domain = zero CORS issues):',
    '   - Bind Workers Static Assets (env.ASSETS) to serve the built dist/ folder on "/" and SPA routes.',
    `   - Create a Cloudflare Access self-hosted application protecting https://${host}/, /command, /ai/diagnose, /logs, and /errors (allow ONLY email: ${email} using OTP or Google login).`,
    `   - Create a Bypass Access policy ONLY for GET/POST /<slug>/webhook (active slugs: ${slugs}) and GET /health so external webhooks keep working.`,
    '',
    '3. Strict auth, CORS, and input safeguards inside the Worker:',
    '   - Enforce timing-safe Authorization: Bearer env.COMMAND_TOKEN on /command, /ai/diagnose, GET /logs, GET /errors (and ERROR_INGEST_TOKEN or COMMAND_TOKEN on POST /errors).',
    '   - Never use Access-Control-Allow-Origin: * on authenticated routes; allow only same-origin or exact matches in env.ALLOWED_ORIGINS (reject disallowed origins with 403).',
    '   - Fail closed on POST /<slug>/webhook: require <SLUG>_WEBHOOK_SECRET via timing-safe comparison (return 500 if unset).',
    '   - Enforce 100 KB request body cap, https-only SSRF-safe upstream target validation (block localhost/private IPs), redirect: "manual", and security headers (X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin, X-Robots-Tag: noindex, nofollow, Cache-Control: no-store).',
    '',
    '4. Secrets & live logs:',
    '   - Create a Cloudflare KV namespace and bind it as LOGS_KV for storing the latest 100 sanitized webhook/command/error events.',
    '   - Add secrets via Wrangler (never in code or git): COMMAND_TOKEN (32+ random bytes), GITHUB_TOKEN (fine-grained PAT strictly scoped to issues:write and actions:write), GEMINI_API_KEY, optional ERROR_INGEST_TOKEN, TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID, and per-project <SLUG>_VERIFY_TOKEN, <SLUG>_WEBHOOK_SECRET, <SLUG>_TARGET_URL.',
    '   - Enable Cloudflare WAF rate limiting on /command, /ai/diagnose, and /*/webhook (e.g., 60 req/min per IP) and confirm HTTPS Always-Use-HTTPS is ON.',
    '',
    '5. Final verification tests:',
    `   - Confirm unauthenticated curl https://${host}/ does NOT reveal any project slugs or route lists.`,
    `   - Confirm curl https://${host}/health returns only {"ok":true}.`,
    `   - Confirm POST https://${host}/command without Bearer token returns HTTP 401.`,
    `   - Confirm POST https://${host}/errors without token returns HTTP 401.`,
    `   - Confirm opening https://${host}/ in a fresh incognito browser prompts Cloudflare Access login for ${email}.`,
  ].join('\n');
}

