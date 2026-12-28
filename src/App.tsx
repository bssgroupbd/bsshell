import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bug,
  Film,
  FlaskConical,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  Menu,
  Moon,
  Network,
  Palette,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import type {
  AdvisorDraft,
  BugAnalysis,
  CommandGatewaySettings,
  ErrorItem,
  LogLevel,
  ModuleId,
  Project,
  ReleaseGateState,
  RequestRecord,
  VideoAnalysisRecord,
  VideoDetectedIssue,
  WebhookBuilderState,
  WebhookTestCase,
  WebhookTestResult,
  WebhookTestSuiteRun,
  WorkspaceState,
} from './types';
import { getDefaultState, STORAGE_KEY } from './data/seed';
import { analyzeBug, GATEWAY_BASE, maskHeaders, slugify, uid } from './utils/bssLogic';
import { downloadTextFile, fmtDateTime } from './utils/formatters';
import { evaluateTestAssertion } from './utils/webhookTests';
import {
  buildHealthMatrixProbes,
  evaluateHealthMatrixProbe,
  makeHealthCellKey,
  summarizeHealthMatrix,
  type HealthMatrixCellResult,
} from './utils/healthMatrix';
import {
  CF_ACCOUNT_TOKENS_SESSION_KEY,
  CF_ERROR_INGEST_TOKENS_SESSION_KEY,
  COMMAND_TOKEN_SESSION_KEY,
  deriveAiDiagnoseUrl,
  ensureCloudflareAccounts,
  extractAccountErrorIngestTokensForSession,
  extractAccountTokensForSession,
  formatCommandErrorDiagnostic,
  formatOrchestratorTerminalOutput,
  isSafeGitRef,
  isSafeWorkflowFile,
  normalizeAiDiagnosis,
  parseOwnerRepo,
  resolveCommandTargetUrl,
  resolveEffectiveCommandGateway,
  simulateOrchestratorAction,
  stripNonPersistedAccountTokens,
  type OrchestratorAction,
} from './utils/orchestrator';
import { OverviewView } from './components/OverviewView';
import { TerminalView } from './components/TerminalView';
import { WebhookTestsView } from './components/WebhookTestsView';
import { ErrorInboxView } from './components/ErrorInboxView';
import { AdvisorView } from './components/AdvisorView';
import { VideoAnalyzerView } from './components/VideoAnalyzerView';
import { UiUxView } from './components/UiUxView';
import { GatewayView } from './components/GatewayView';
import { ReleaseView } from './components/ReleaseView';
import { HistoryView } from './components/HistoryView';
import { ProjectModal } from './components/ProjectModal';
import { BackupModal } from './components/BackupModal';
import { SecurityModal } from './components/SecurityModal';
import { CommandGatewayModal } from './components/CommandGatewayModal';
import { Modal } from './components/Modal';
import { ToastContainer, type ToastMessage } from './components/ToastContainer';

function readSessionTokenMap(key: string): Record<string, string> {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.trim()) clean[k] = v.trim();
      }
      return clean;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

function loadWorkspace(): WorkspaceState {
  const def = getDefaultState();
  let legacySessionToken = '';
  try {
    legacySessionToken = sessionStorage.getItem(COMMAND_TOKEN_SESSION_KEY) || '';
  } catch {
    legacySessionToken = '';
  }
  const sessionTokenMap = readSessionTokenMap(CF_ACCOUNT_TOKENS_SESSION_KEY);
  const sessionErrorTokenMap = readSessionTokenMap(CF_ERROR_INGEST_TOKENS_SESSION_KEY);

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const { accounts, defaultAccountId } = ensureCloudflareAccounts(
        def,
        sessionTokenMap,
        legacySessionToken,
        sessionErrorTokenMap,
      );
      const defaultAcc = accounts.find(a => a.id === defaultAccountId) || accounts[0];
      return {
        ...def,
        cloudflareAccounts: accounts,
        defaultCloudflareAccountId: defaultAccountId,
        commandGateway: {
          ...def.commandGateway,
          token: defaultAcc?.token || legacySessionToken,
        },
      };
    }
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    const legacyGateway: CommandGatewaySettings = {
      ...def.commandGateway,
      ...(parsed.commandGateway || {}),
    };
    const { accounts, defaultAccountId } = ensureCloudflareAccounts(
      {
        cloudflareAccounts: parsed.cloudflareAccounts,
        defaultCloudflareAccountId: parsed.defaultCloudflareAccountId,
        commandGateway: legacyGateway,
      },
      sessionTokenMap,
      legacySessionToken,
      sessionErrorTokenMap,
    );
    const defaultAcc = accounts.find(a => a.id === defaultAccountId) || accounts[0];
    const mergedGateway: CommandGatewaySettings = {
      ...legacyGateway,
      gatewayUrl: defaultAcc?.gatewayUrl || legacyGateway.gatewayUrl,
      fallbackUrl: defaultAcc?.fallbackUrl ?? legacyGateway.fallbackUrl,
      useFallback: defaultAcc?.useFallback ?? legacyGateway.useFallback,
      token: defaultAcc?.token || '',
      persistToken: defaultAcc?.persistToken ?? legacyGateway.persistToken,
    };
    return {
      ...def,
      ...parsed,
      uiChecklist: { ...def.uiChecklist, ...(parsed.uiChecklist || {}) },
      advisorDraft: { ...def.advisorDraft, ...(parsed.advisorDraft || {}) },
      webhookBuilder: { ...def.webhookBuilder, ...(parsed.webhookBuilder || {}) },
      contrast: { ...def.contrast, ...(parsed.contrast || {}) },
      designPrompt: { ...def.designPrompt, ...(parsed.designPrompt || {}) },
      envChecked: parsed.envChecked || {},
      releaseGates: parsed.releaseGates || def.releaseGates,
      videoHistory: Array.isArray(parsed.videoHistory) ? parsed.videoHistory : [],
      customWebhookTests: Array.isArray(parsed.customWebhookTests) ? parsed.customWebhookTests : [],
      webhookTestResults: parsed.webhookTestResults || {},
      webhookTestRuns: Array.isArray(parsed.webhookTestRuns) ? parsed.webhookTestRuns : [],
      commandGateway: mergedGateway,
      cloudflareAccounts: accounts,
      defaultCloudflareAccountId: defaultAccountId,
    };
  } catch {
    return {
      ...def,
      commandGateway: { ...def.commandGateway, token: legacySessionToken },
    };
  }
}

const NAV_ITEMS: Array<{ id: ModuleId; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview & projects', icon: LayoutGrid },
  { id: 'terminal', label: 'Cloud Shell terminal', icon: SquareTerminal },
  { id: 'tests', label: 'Webhook tests', icon: FlaskConical },
  { id: 'errors', label: 'Live error inbox', icon: Bug },
  { id: 'advisor', label: 'Bug fix advisor', icon: Sparkles },
  { id: 'video', label: 'Video analyzer', icon: Film },
  { id: 'uiux', label: 'UI/UX advisor', icon: Palette },
  { id: 'gateway', label: 'Gateway generator', icon: Network },
  { id: 'release', label: 'Release gate', icon: ShieldCheck },
  { id: 'history', label: 'Request history', icon: History },
];

export default function App() {
  const [state, setState] = useState<WorkspaceState>(loadWorkspace);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [commandGatewayOpen, setCommandGatewayOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [matrixResults, setMatrixResults] = useState<Record<string, HealthMatrixCellResult>>({});
  const [matrixRunningKeys, setMatrixRunningKeys] = useState<Set<string>>(new Set());
  const [matrixSweeping, setMatrixSweeping] = useState(false);
  const [matrixProgress, setMatrixProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Sync theme to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', state.theme === 'dark');
  }, [state.theme]);

  // Persist workspace to localStorage (keep account tokens in sessionStorage unless user opted in per account)
  useEffect(() => {
    try {
      const tokenMap = extractAccountTokensForSession(state.cloudflareAccounts);
      if (Object.keys(tokenMap).length > 0) {
        sessionStorage.setItem(CF_ACCOUNT_TOKENS_SESSION_KEY, JSON.stringify(tokenMap));
      } else {
        sessionStorage.removeItem(CF_ACCOUNT_TOKENS_SESSION_KEY);
      }
      const errorTokenMap = extractAccountErrorIngestTokensForSession(state.cloudflareAccounts);
      if (Object.keys(errorTokenMap).length > 0) {
        sessionStorage.setItem(CF_ERROR_INGEST_TOKENS_SESSION_KEY, JSON.stringify(errorTokenMap));
      } else {
        sessionStorage.removeItem(CF_ERROR_INGEST_TOKENS_SESSION_KEY);
      }
      const defaultAcc =
        state.cloudflareAccounts.find(a => a.id === state.defaultCloudflareAccountId) || state.cloudflareAccounts[0];
      if (defaultAcc?.token) {
        sessionStorage.setItem(COMMAND_TOKEN_SESSION_KEY, defaultAcc.token);
      } else {
        sessionStorage.removeItem(COMMAND_TOKEN_SESSION_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
    try {
      const sanitizedAccounts = stripNonPersistedAccountTokens(state.cloudflareAccounts);
      const toStore: WorkspaceState = {
        ...state,
        cloudflareAccounts: sanitizedAccounts,
        commandGateway: state.commandGateway.persistToken
          ? state.commandGateway
          : { ...state.commandGateway, token: '' },
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [state]);

  // Close search dropdown on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const addToast = useCallback((message: string, type: ToastMessage['type'] = 'info') => {
    const id = uid('toast');
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3400);
  }, []);

  const activeProject = useMemo(
    () => state.projects.find(p => p.id === state.activeProjectId) || state.projects[0] || null,
    [state.projects, state.activeProjectId],
  );

  const activeAccountResolved = useMemo(
    () =>
      resolveEffectiveCommandGateway(
        state.commandGateway,
        activeProject,
        state.cloudflareAccounts,
        state.defaultCloudflareAccountId,
      ),
    [state.commandGateway, activeProject, state.cloudflareAccounts, state.defaultCloudflareAccountId],
  );

  const openErrorCount = useMemo(
    () => state.errors.filter(e => e.status === 'open').length,
    [state.errors],
  );

  const appendLog = useCallback((level: LogLevel, text: string) => {
    setState(prev => ({
      ...prev,
      terminalLogs: [...prev.terminalLogs, { ts: new Date().toISOString(), level, text }].slice(-250),
    }));
  }, []);

  const executeRequest = useCallback(
    async ({
      project,
      method,
      url,
      headers = {},
      payload = null,
      simulate = false,
      useServerProxy = false,
      label = '',
    }: {
      project: Project | null;
      method: string;
      url: string;
      headers?: Record<string, string>;
      payload?: string | null;
      simulate?: boolean;
      useServerProxy?: boolean;
      label?: string;
    }) => {
      const start = performance.now();
      const ts = new Date().toISOString();
      const mode: RequestRecord['mode'] = simulate ? 'SIM' : useServerProxy ? 'PROXY' : 'LIVE';

      appendLog('cmd', `${method} ${url} [${mode}]${label ? ` — ${label}` : ''}`);
      if (payload) {
        const flat = payload.replace(/\s+/g, ' ');
        appendLog('muted', `Payload: ${flat.slice(0, 180)}${flat.length > 180 ? '…' : ''}`);
      }

      let status = 0;
      let responseText = '';
      let latencyMs = 0;

      if (simulate) {
        await new Promise(r => setTimeout(r, 120 + Math.floor(Math.random() * 140)));
        latencyMs = Math.round(performance.now() - start);
        if (url.includes('/health')) {
          status = 200;
          responseText = JSON.stringify(
            {
              ok: true,
              gateway: 'api.bssgroupbd.com',
              project: project?.slug || 'core',
              uptime: '99.98%',
              mode: 'simulated',
              timestamp: ts,
            },
            null,
            2,
          );
        } else if (method === 'OPTIONS') {
          status = 204;
          responseText = 'OPTIONS 204 No Content (CORS preflight headers simulated)';
        } else if (method === 'GET' && url.includes('hub.verify_token')) {
          const parsedUrl = new URL(url);
          const got = parsedUrl.searchParams.get('hub.verify_token');
          const challenge = parsedUrl.searchParams.get('hub.challenge') || 'bss_challenge_ok';
          const expected = project?.verifyToken || '';
          if (expected && got === expected) {
            status = 200;
            responseText = challenge;
          } else {
            status = 403;
            responseText = JSON.stringify(
              {
                ok: false,
                error: 'hub.verify_token mismatch',
                expectedHint: expected ? `Set token matching ${project?.slug}` : 'No verify token configured',
              },
              null,
              2,
            );
          }
        } else {
          const secretKey = Object.keys(headers).find(k => k.toLowerCase() === 'x-webhook-secret');
          const provided = secretKey ? headers[secretKey] : '';
          if (project?.webhookSecret && provided !== project.webhookSecret) {
            status = 401;
            responseText = JSON.stringify({ ok: false, error: 'Missing or invalid x-webhook-secret header' }, null, 2);
          } else {
            status = 200;
            responseText = JSON.stringify(
              {
                ok: true,
                received: true,
                slug: project?.slug || 'core',
                forwardedTo: project?.erpTargetUrl ? 'env.TARGET_URL (configured)' : 'not configured (dry-run ok)',
                echoTimestamp: ts,
              },
              null,
              2,
            );
          }
        }
      } else if (useServerProxy) {
        try {
          const res = await fetch('/api/proxy-request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, method, headers, body: payload }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            status?: number;
            latencyMs?: number;
            responseText?: string;
            error?: string;
          };
          status = data.status ?? 0;
          latencyMs = data.latencyMs ?? Math.round(performance.now() - start);
          responseText = data.responseText || data.error || `HTTP ${res.status}`;
        } catch (err) {
          status = 0;
          latencyMs = Math.round(performance.now() - start);
          responseText = `Proxy error: ${err instanceof Error ? err.message : String(err)}`;
        }
      } else {
        try {
          const opts: RequestInit = { method, headers: { ...headers } };
          if (method !== 'GET' && method !== 'HEAD' && payload) {
            opts.body = payload;
            if (!Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) {
              (opts.headers as Record<string, string>)['Content-Type'] = 'application/json';
            }
          }
          const res = await fetch(url, opts);
          status = res.status;
          responseText = (await res.text()) || `(Empty body — HTTP ${res.status} ${res.statusText})`;
        } catch (err) {
          status = 0;
          responseText = `Network / CORS diagnostic:\n${err instanceof Error ? err.message : String(err)}\n\nTip: Enable "Simulate" or "Via server proxy" to bypass browser CORS restrictions.`;
        }
        latencyMs = Math.round(performance.now() - start);
      }

      const record: RequestRecord = {
        id: uid('req'),
        projectId: project ? project.id : null,
        method,
        url,
        status,
        mode,
        latencyMs,
        ts,
        headers: maskHeaders(headers),
        payload,
        response: responseText,
      };

      const statusLog: { level: LogLevel; text: string } =
        status >= 200 && status < 300
          ? { level: 'success', text: `HTTP ${status} OK (${latencyMs}ms) [${mode}]` }
          : status === 401 || status === 403
            ? { level: 'warning', text: `HTTP ${status} Auth/Verify Rejected (${latencyMs}ms)` }
            : status >= 500
              ? { level: 'error', text: `HTTP ${status} Server Error (${latencyMs}ms)` }
              : status === 0
                ? { level: 'error', text: `NETWORK/CORS FAILURE (${latencyMs}ms)` }
                : { level: 'warning', text: `HTTP ${status} (${latencyMs}ms)` };

      setState(prev => ({
        ...prev,
        projects: prev.projects.map(p =>
          project && p.id === project.id ? { ...p, lastPingAt: ts, lastLatencyMs: latencyMs, lastStatus: status } : p,
        ),
        requestHistory: [record, ...prev.requestHistory].slice(0, 100),
        terminalLogs: [
          ...prev.terminalLogs,
          { ts: new Date().toISOString(), ...statusLog },
          {
            ts: new Date().toISOString(),
            level: 'output' as LogLevel,
            text: responseText.slice(0, 600) + (responseText.length > 600 ? '\n…(see Request history)' : ''),
          },
        ].slice(-250),
      }));

      return { status, latencyMs, responseText, mode };
    },
    [appendLog],
  );

  const handleChangeExecutionMode = useCallback((nextMode: 'SIM' | 'PROXY' | 'LIVE') => {
    setState(prev => ({
      ...prev,
      webhookBuilder: {
        ...prev.webhookBuilder,
        simulateMode: nextMode === 'SIM',
        useServerProxy: nextMode === 'PROXY',
      },
    }));
  }, []);

  const handleRunHealthMatrix = useCallback(
    async (targetProjects: Project[]) => {
      if (matrixSweeping) return;
      const active = targetProjects.filter(p => !p.archived);
      const probes = active.flatMap(p => buildHealthMatrixProbes(p)).filter(pr => pr.configured);
      if (!probes.length) {
        addToast('No active project endpoints available to test', 'warning');
        return;
      }

      const projectById = new Map(active.map(p => [p.id, p]));
      const runningSet = new Set(probes.map(pr => makeHealthCellKey(pr.projectId, pr.key)));
      const collected: Record<string, HealthMatrixCellResult> = {};
      let done = 0;

      setMatrixSweeping(true);
      setMatrixRunningKeys(runningSet);
      setMatrixProgress({ done: 0, total: probes.length });

      const modeLabel = state.webhookBuilder.simulateMode
        ? 'SIM'
        : state.webhookBuilder.useServerProxy
          ? 'PROXY'
          : 'LIVE';
      addToast(`Testing ${probes.length} endpoints across ${active.length} active projects (${modeLabel})…`, 'info');

      try {
        const concurrency = Math.min(4, probes.length);
        let cursor = 0;
        const workers = Array.from({ length: concurrency }, async () => {
          while (cursor < probes.length) {
            const idx = cursor++;
            const probe = probes[idx];
            const cellKey = makeHealthCellKey(probe.projectId, probe.key);
            const proj = projectById.get(probe.projectId) || null;
            const outcome = await executeRequest({
              project: proj,
              method: probe.method,
              url: probe.url,
              headers: probe.headers,
              payload: probe.body ?? null,
              simulate: state.webhookBuilder.simulateMode,
              useServerProxy: state.webhookBuilder.useServerProxy,
              label: `Health matrix: ${probe.label}`,
            });
            const cell = evaluateHealthMatrixProbe(probe, outcome);
            collected[cellKey] = cell;
            done += 1;

            setMatrixResults(prev => ({ ...prev, [cellKey]: cell }));
            setMatrixRunningKeys(prev => {
              const next = new Set(prev);
              next.delete(cellKey);
              return next;
            });
            setMatrixProgress({ done, total: probes.length });
          }
        });

        await Promise.all(workers);
        const summary = summarizeHealthMatrix(active, collected);
        if (summary.downProjects > 0) {
          addToast(
            `Health matrix: ${summary.healthyProjects} healthy, ${summary.degradedProjects} degraded, ${summary.downProjects} down`,
            'error',
          );
        } else if (summary.degradedProjects > 0) {
          addToast(
            `Health matrix: ${summary.healthyProjects} healthy, ${summary.degradedProjects} degraded (${summary.passRate ?? 0}% pass)`,
            'warning',
          );
        } else {
          addToast(
            `All ${summary.healthyProjects} active projects healthy (${summary.passRate ?? 100}% pass · avg ${summary.avgLatencyMs ?? 0}ms)`,
            'success',
          );
        }
      } finally {
        setMatrixRunningKeys(new Set());
        setMatrixSweeping(false);
      }
    },
    [addToast, executeRequest, matrixSweeping, state.webhookBuilder.simulateMode, state.webhookBuilder.useServerProxy],
  );

  const executeOrchestratorCommand = useCallback(
    async ({
      action,
      payload,
      project,
    }: {
      action: OrchestratorAction;
      payload: Record<string, unknown>;
      project: Project | null;
    }): Promise<{ ok: boolean; status: number; latencyMs: number; body: Record<string, unknown>; simulated: boolean; errorMessage?: string }> => {
      const resolved = resolveEffectiveCommandGateway(
        state.commandGateway,
        project,
        state.cloudflareAccounts,
        state.defaultCloudflareAccountId,
      );
      const gw = resolved.gateway;
      const accountLabel = resolved.account?.label || 'Default';
      const baseTarget = resolveCommandTargetUrl(gw);
      const targetUrl = action === 'diagnose' ? deriveAiDiagnoseUrl(baseTarget) : baseTarget;
      const start = performance.now();
      const ts = new Date().toISOString();
      const isSim = gw.simulateMode;
      const mode: RequestRecord['mode'] = isSim ? 'SIM' : 'LIVE';

      const requestBody =
        action === 'diagnose'
          ? {
              project: project?.slug || 'core',
              issueType: payload.issueType || 'Runtime Bug',
              stack: payload.stack || 'Web/API',
              errorLog: payload.errorLog || payload.error || '',
              codeSnippet: payload.codeSnippet || '',
              notify: gw.autoAlert,
            }
          : {
              action,
              project: project?.slug || 'core',
              notify: gw.autoAlert,
              payload,
            };

      const rawHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (!isSim && gw.token) {
        rawHeaders.Authorization = `Bearer ${gw.token}`;
      }

      let status = 0;
      let responseBody: Record<string, unknown> = {};
      let responseText = '';
      let errorMessage = '';

      if (isSim) {
        await new Promise(r => setTimeout(r, 140 + Math.floor(Math.random() * 120)));
        const sim = simulateOrchestratorAction({
          action,
          project,
          payload,
          autoAlert: gw.autoAlert,
        });
        status = sim.status;
        responseBody = sim.body;
        responseText = JSON.stringify(sim.body, null, 2);
      } else {
        if (!gw.token.trim()) {
          status = 401;
          errorMessage = formatCommandErrorDiagnostic(401, 'No Bearer token entered in Command Gateway Settings');
          responseBody = { ok: false, error: errorMessage };
          responseText = JSON.stringify(responseBody, null, 2);
        } else {
          try {
            const res = await fetch(targetUrl, {
              method: 'POST',
              headers: rawHeaders,
              body: JSON.stringify(requestBody),
            });
            status = res.status;
            const text = await res.text();
            if (text) {
              try {
                responseBody = JSON.parse(text) as Record<string, unknown>;
                responseText = JSON.stringify(responseBody, null, 2);
              } catch {
                responseBody = { ok: res.ok, raw: text };
                responseText = text;
              }
            } else {
              responseBody = {
                ok: res.ok,
                action,
                repo: payload.repo || project?.githubRepo,
                workflow: payload.workflow || project?.defaultWorkflow || 'deploy.yml',
                ref: payload.ref || 'main',
              };
              responseText = JSON.stringify(responseBody, null, 2);
            }
            if (!res.ok) {
              const detail = typeof responseBody.error === 'string' ? responseBody.error : '';
              errorMessage = formatCommandErrorDiagnostic(res.status, detail);
            }
          } catch (err) {
            status = 0;
            const msg = err instanceof Error ? err.message : String(err);
            errorMessage = formatCommandErrorDiagnostic(0, msg);
            responseBody = { ok: false, error: errorMessage };
            responseText = JSON.stringify(responseBody, null, 2);
          }
        }
      }

      const latencyMs = Math.round(performance.now() - start);
      const ok = status >= 200 && status < 300;
      const modeLabel = isSim
        ? `SIM · ${accountLabel}`
        : gw.useFallback && gw.fallbackUrl
          ? `LIVE · ${accountLabel} (FALLBACK)`
          : `LIVE · ${accountLabel}`;

      const record: RequestRecord = {
        id: uid('req'),
        projectId: project ? project.id : null,
        method: 'POST',
        url: targetUrl,
        status,
        mode,
        latencyMs,
        ts,
        headers: maskHeaders(rawHeaders),
        payload: JSON.stringify(requestBody, null, 2),
        response: responseText,
      };

      const logLevel: LogLevel = ok ? 'success' : status === 401 || status === 403 ? 'warning' : 'error';
      const formattedOutput = ok
        ? formatOrchestratorTerminalOutput(action, responseBody, status, latencyMs, modeLabel)
        : `[${modeLabel}] ${errorMessage || formatCommandErrorDiagnostic(status)} (${latencyMs}ms)`;

      setState(prev => ({
        ...prev,
        projects: prev.projects.map(p =>
          project && p.id === project.id ? { ...p, lastPingAt: ts, lastLatencyMs: latencyMs, lastStatus: status } : p,
        ),
        requestHistory: [record, ...prev.requestHistory].slice(0, 100),
        terminalLogs: [
          ...prev.terminalLogs,
          { ts: new Date().toISOString(), level: logLevel, text: formattedOutput },
        ].slice(-250),
      }));

      return { ok, status, latencyMs, body: responseBody, simulated: isSim, errorMessage };
    },
    [state.commandGateway, state.cloudflareAccounts, state.defaultCloudflareAccountId],
  );

  const runLiveAiDiagnose = useCallback(
    async (draft: AdvisorDraft) => {
      const outcome = await executeOrchestratorCommand({
        action: 'diagnose',
        project: activeProject,
        payload: {
          issueType: draft.issueType,
          stack: draft.stack,
          errorLog: draft.errorLog,
          codeSnippet: draft.codeSnippet,
        },
      });

      const normalized = outcome.ok ? normalizeAiDiagnosis(outcome.body) : null;
      if (normalized) {
        const analysis: BugAnalysis = {
          findings: [normalized.rootCause],
          patchSteps: normalized.patchStrategy,
          fixedSnippet: normalized.fixedSnippet,
          severity: normalized.severity,
          aiStudioPrompt:
            normalized.aiStudioPrompt ||
            `Fix [${normalized.severity.toUpperCase()}] issue: ${normalized.rootCause}\n\n${draft.errorLog}`,
          githubIssue: `### [${normalized.severity.toUpperCase()}] ${draft.issueType} — ${activeProject?.name || 'Project'}\n\n**Root Cause**\n${normalized.rootCause}\n\n**Patch Strategy**\n${normalized.patchStrategy.map((s, i) => `${i + 1}. ${s}`).join('\n')}${normalized.fixedSnippet ? `\n\n\`\`\`\n${normalized.fixedSnippet}\n\`\`\`` : ''}`,
          analyzedAt: new Date().toISOString(),
          source: outcome.simulated ? 'sim-ai' : 'live-ai',
        };
        setState(prev => ({
          ...prev,
          advisorDraft: { ...prev.advisorDraft, lastAnalysis: analysis },
        }));
        addToast(
          outcome.simulated ? 'Simulated AI diagnosis complete' : 'Live AI diagnosis complete',
          'success',
        );
        return;
      }

      // Clean fallback to built-in client analyzer
      const fallbackAnalysis: BugAnalysis = {
        ...analyzeBug(draft, activeProject),
        source: 'local',
      };
      setState(prev => ({
        ...prev,
        advisorDraft: { ...prev.advisorDraft, lastAnalysis: fallbackAnalysis },
      }));
      addToast(
        outcome.errorMessage
          ? `Live AI unavailable — used local analyzer (${outcome.errorMessage.slice(0, 72)})`
          : 'Used built-in local analyzer fallback',
        'warning',
      );
    },
    [activeProject, addToast, executeOrchestratorCommand],
  );

  const runTerminalCommand = useCallback(
    async (raw: string) => {
      const p = activeProject;
      setState(prev => ({
        ...prev,
        commandHistory: [raw, ...prev.commandHistory].slice(0, 40),
        terminalLogs: [
          ...prev.terminalLogs,
          { ts: new Date().toISOString(), level: 'cmd' as LogLevel, text: `bss@shell:${p?.slug || 'core'}$ ${raw}` },
        ].slice(-250),
      }));

      const parts = raw.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const rest = raw.slice(cmd.length).trim();

      if (cmd === 'help') {
        appendLog(
          'info',
          [
            'Available BSSShell commands:',
            '  help                         Show this command list',
            '  clear                        Clear terminal output',
            '  projects                     List all registered projects',
            '  use <slug>                   Switch active project context',
            '  status                       Show active project & gateway status',
            '  health                       Ping https://api.bssgroupbd.com/health',
            '  verify <token>               Test GET ?hub.verify_token=<token>',
            '  send <json>                  Send POST webhook payload to active project',
            '  gh-issue <title> | <body>    Create a GitHub Issue on active project repo',
            '  gh-runs                      Fetch latest 5 GitHub Actions workflow runs',
            '  gh-dispatch <workflow> [ref] Trigger workflow_dispatch (default ref: main)',
            '  alert <message>              Send instant Telegram / WhatsApp alert',
            '  diagnose <error>             Diagnose error via POST /ai/diagnose',
            '  env                          List required Cloudflare/Vercel env var keys',
            '  curl <url>                   Perform GET request against a public https:// URL',
            '  export-logs                  Download terminal output as a .txt file',
          ].join('\n'),
        );
      } else if (cmd === 'clear') {
        setState(prev => ({ ...prev, terminalLogs: [] }));
      } else if (cmd === 'projects') {
        const lines = state.projects.map(
          pr =>
            `${pr.id === state.activeProjectId ? '* ' : '  '}${pr.slug.padEnd(14)} ${pr.env.padEnd(8)} ${
              pr.archived ? '[archived] ' : ''
            }${pr.name} → ${pr.gatewayUrl}`,
        );
        appendLog('output', lines.join('\n'));
      } else if (cmd === 'use') {
        const target = state.projects.find(pr => pr.slug.toLowerCase() === rest.toLowerCase());
        if (!target) {
          appendLog('error', `Project slug "${rest}" not found. Run "projects" to see slugs.`);
        } else {
          setState(prev => ({ ...prev, activeProjectId: target.id }));
          appendLog('success', `Switched active project to ${target.name} (${target.slug})`);
        }
      } else if (cmd === 'status') {
        if (!p) {
          appendLog('warning', 'No active project selected.');
          return;
        }
        const errCount = state.errors.filter(e => e.projectId === p.id && e.status === 'open').length;
        appendLog(
          'output',
          [
            `Project:      ${p.name} (${p.slug})`,
            `Environment:  ${p.env}${p.archived ? ' [archived]' : ''}`,
            `CF Account:   ${activeAccountResolved.account?.label || 'Default'} → ${resolveCommandTargetUrl(activeAccountResolved.gateway)}`,
            `Gateway URL:  ${p.gatewayUrl}`,
            `Fallback:     ${p.fallbackWorkerUrl || '(none)'}`,
            `Last Ping:    ${p.lastPingAt ? `${fmtDateTime(p.lastPingAt)} (${p.lastStatus} · ${p.lastLatencyMs}ms)` : 'Never'}`,
            `Open Errors:  ${errCount}`,
            `Mode:         ${state.webhookBuilder.simulateMode ? 'SIM (Dry-Run)' : state.webhookBuilder.useServerProxy ? 'PROXY' : 'LIVE'}`,
          ].join('\n'),
        );
      } else if (cmd === 'health') {
        await executeRequest({
          project: p,
          method: 'GET',
          url: `${GATEWAY_BASE}/health`,
          simulate: state.webhookBuilder.simulateMode,
          useServerProxy: state.webhookBuilder.useServerProxy,
          label: 'CLI health',
        });
      } else if (cmd === 'verify') {
        const tok = rest || p?.verifyToken || 'demo_token';
        const url = `${p?.gatewayUrl || `${GATEWAY_BASE}/health`}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(
          tok,
        )}&hub.challenge=cli_ok`;
        await executeRequest({
          project: p,
          method: 'GET',
          url,
          simulate: state.webhookBuilder.simulateMode,
          useServerProxy: state.webhookBuilder.useServerProxy,
          label: 'CLI verify',
        });
      } else if (cmd === 'send') {
        if (!rest) {
          appendLog('warning', 'Usage: send {"event":"test.ping"}');
          return;
        }
        try {
          JSON.parse(rest);
        } catch (err) {
          appendLog('error', `Invalid JSON: ${err instanceof Error ? err.message : 'syntax error'}`);
          return;
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (p?.webhookSecret) headers['x-webhook-secret'] = p.webhookSecret;
        await executeRequest({
          project: p,
          method: 'POST',
          url: p?.gatewayUrl || `${GATEWAY_BASE}/webhook`,
          headers,
          payload: rest,
          simulate: state.webhookBuilder.simulateMode,
          useServerProxy: state.webhookBuilder.useServerProxy,
          label: 'CLI send',
        });
      } else if (cmd === 'gh-issue') {
        if (!rest) {
          appendLog('warning', 'Usage: gh-issue <title> | <body>');
          return;
        }
        const [titlePart, ...bodyParts] = rest.split('|');
        const title = titlePart.trim();
        const body = bodyParts.join('|').trim();
        if (!title) {
          appendLog('warning', 'Issue title cannot be empty. Usage: gh-issue <title> | <body>');
          return;
        }
        const repoObj = parseOwnerRepo(p?.githubRepo || p?.githubUrl);
        if (!state.commandGateway.simulateMode && !repoObj) {
          appendLog('error', 'Configure "GitHub Repo (owner/repo)" in Edit Project before running Live gh-issue.');
          return;
        }
        await executeOrchestratorCommand({
          action: 'gh-issue',
          project: p,
          payload: {
            repo: repoObj ? `${repoObj.owner}/${repoObj.repo}` : '',
            title,
            body,
          },
        });
      } else if (cmd === 'gh-runs') {
        const repoObj = parseOwnerRepo(p?.githubRepo || p?.githubUrl);
        if (!state.commandGateway.simulateMode && !repoObj) {
          appendLog('error', 'Configure "GitHub Repo (owner/repo)" in Edit Project before running Live gh-runs.');
          return;
        }
        await executeOrchestratorCommand({
          action: 'gh-runs',
          project: p,
          payload: { repo: repoObj ? `${repoObj.owner}/${repoObj.repo}` : '' },
        });
      } else if (cmd === 'gh-dispatch') {
        const argParts = rest ? rest.split(/\s+/) : [];
        const workflow = argParts[0] || p?.defaultWorkflow || 'deploy.yml';
        const ref = argParts[1] || 'main';
        if (!isSafeWorkflowFile(workflow)) {
          appendLog('error', `Invalid workflow filename "${workflow}". Expected e.g. deploy.yml`);
          return;
        }
        if (!isSafeGitRef(ref)) {
          appendLog('error', `Invalid branch/ref "${ref}".`);
          return;
        }
        const repoObj = parseOwnerRepo(p?.githubRepo || p?.githubUrl);
        if (!state.commandGateway.simulateMode && !repoObj) {
          appendLog('error', 'Configure "GitHub Repo (owner/repo)" in Edit Project before running Live gh-dispatch.');
          return;
        }
        await executeOrchestratorCommand({
          action: 'gh-dispatch',
          project: p,
          payload: {
            repo: repoObj ? `${repoObj.owner}/${repoObj.repo}` : '',
            workflow,
            ref,
          },
        });
      } else if (cmd === 'alert') {
        if (!rest) {
          appendLog('warning', 'Usage: alert <message>');
          return;
        }
        await executeOrchestratorCommand({
          action: 'alert',
          project: p,
          payload: { message: rest },
        });
      } else if (cmd === 'diagnose') {
        if (!rest) {
          appendLog('warning', 'Usage: diagnose <error message or stack trace>');
          return;
        }
        await executeOrchestratorCommand({
          action: 'diagnose',
          project: p,
          payload: { errorLog: rest, stack: 'Cloudflare Worker / Web' },
        });
      } else if (cmd === 'env') {
        if (!p) return;
        const prefix = p.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
        appendLog(
          'output',
          [
            `Required environment variables for ${p.name}:`,
            `  ${prefix}_VERIFY_TOKEN   = ${p.verifyToken ? '(set locally, masked)' : '(not set)'}`,
            `  ${prefix}_WEBHOOK_SECRET = ${p.webhookSecret ? '(set locally, masked)' : '(not set)'}`,
            `  ${prefix}_TARGET_URL     = ${p.erpTargetUrl ? '(set)' : '(not set)'}`,
            `  GitHub Repo              = ${p.githubRepo || '(not set)'}`,
            `  Default Workflow         = ${p.defaultWorkflow || 'deploy.yml'}`,
            `  CF Account Profile       = ${activeAccountResolved.account?.label || 'Default'}`,
            `  Command Gateway Mode     = ${state.commandGateway.simulateMode ? 'SIM (Dry-Run)' : 'LIVE'}`,
            `  Command Gateway URL      = ${resolveCommandTargetUrl(activeAccountResolved.gateway)}`,
          ].join('\n'),
        );
      } else if (cmd === 'curl') {
        if (!rest || !/^https:\/\//i.test(rest)) {
          appendLog('error', 'Usage: curl https://example.com/endpoint (public HTTPS URLs only)');
          return;
        }
        await executeRequest({
          project: p,
          method: 'GET',
          url: rest,
          simulate: state.webhookBuilder.simulateMode,
          useServerProxy: state.webhookBuilder.useServerProxy,
          label: 'CLI curl',
        });
      } else if (cmd === 'export-logs') {
        const text = state.terminalLogs.map(l => `[${l.ts}] [${l.level.toUpperCase()}] ${l.text}`).join('\n');
        downloadTextFile(`bssshell-logs-${p?.slug || 'core'}.txt`, text);
        appendLog('success', 'Exported terminal log file.');
      } else {
        appendLog('error', `Unknown command: "${cmd}". Type "help" for available commands.`);
      }
    },
    [activeAccountResolved, activeProject, appendLog, executeOrchestratorCommand, executeRequest, state],
  );

  // Global search results
  const searchResults = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return [];
    const results: Array<{ type: string; label: string; sub: string; action: () => void }> = [];

    state.projects.forEach(p => {
      if (
        p.name.toLowerCase().includes(term) ||
        p.slug.toLowerCase().includes(term) ||
        p.gatewayUrl.toLowerCase().includes(term)
      ) {
        results.push({
          type: 'Project',
          label: p.name,
          sub: p.gatewayUrl,
          action: () => setState(prev => ({ ...prev, activeProjectId: p.id, activeModule: 'overview' })),
        });
      }
    });

    state.errors.forEach(err => {
      if (err.title.toLowerCase().includes(term) || err.message.toLowerCase().includes(term)) {
        results.push({
          type: 'Error',
          label: err.title,
          sub: err.severity,
          action: () => setState(prev => ({ ...prev, activeProjectId: err.projectId, activeModule: 'errors' })),
        });
      }
    });

    NAV_ITEMS.forEach(item => {
      if (item.label.toLowerCase().includes(term) || item.id.includes(term)) {
        results.push({
          type: 'Module',
          label: item.label,
          sub: 'Jump to section',
          action: () => setState(prev => ({ ...prev, activeModule: item.id })),
        });
      }
    });

    return results.slice(0, 8);
  }, [searchQuery, state.errors, state.projects]);

  const handleSaveProject = (
    data: Omit<Project, 'id' | 'status' | 'archived' | 'lastPingAt' | 'lastLatencyMs' | 'lastStatus'>,
    existingId: string | null,
  ) => {
    if (existingId) {
      setState(prev => ({
        ...prev,
        projects: prev.projects.map(p => (p.id === existingId ? { ...p, ...data } : p)),
      }));
      addToast(`Updated ${data.name}`, 'success');
    } else {
      const created: Project = {
        ...data,
        id: uid('proj'),
        status: 'active',
        archived: false,
        lastPingAt: null,
        lastLatencyMs: null,
        lastStatus: null,
      };
      setState(prev => ({
        ...prev,
        projects: [...prev.projects, created],
        activeProjectId: created.id,
        terminalLogs: [
          ...prev.terminalLogs,
          {
            ts: new Date().toISOString(),
            level: 'info',
            text: `Added project ${created.name} (${created.slug}) → ${created.gatewayUrl}`,
          },
        ],
      }));
      addToast(`Created project ${created.name}`, 'success');
    }
  };

  const activeGate: ReleaseGateState = useMemo(() => {
    if (!activeProject) {
      return { checklist: {}, deploys: [], rollbackNotes: '' };
    }
    return (
      state.releaseGates[activeProject.id] || {
        checklist: {
          themeParity: false,
          mobile360: false,
          authLogin: false,
          corsVerified: false,
          pagespeed: false,
          errorsClean: false,
          secretsInEnv: false,
        },
        deploys: [],
        rollbackNotes: '',
      }
    );
  }, [activeProject, state.releaseGates]);

  const updateActiveGate = (updater: (prev: ReleaseGateState) => ReleaseGateState) => {
    if (!activeProject) return;
    setState(prev => ({
      ...prev,
      releaseGates: {
        ...prev.releaseGates,
        [activeProject.id]: updater(
          prev.releaseGates[activeProject.id] || { checklist: {}, deploys: [], rollbackNotes: '' },
        ),
      },
    }));
  };

  const handleLogVideoIssue = (issue: VideoDetectedIssue, fileName: string) => {
    const severity =
      issue.severity.toLowerCase() === 'critical'
        ? 'critical'
        : issue.severity.toLowerCase() === 'warning'
          ? 'warning'
          : 'error';
    const newErr: ErrorItem = {
      id: uid('err'),
      projectId: activeProject?.id || state.projects[0]?.id || 'proj_minmax',
      severity,
      title: issue.title,
      source: 'Gemini Neon video',
      stackHint: 'React/Vite',
      issueType: 'Runtime Bug',
      count: 1,
      status: 'open',
      lastSeen: new Date().toISOString(),
      message: issue.detail,
      stack: `Detected in video recording "${fileName}" at ${issue.timestamp}\n\n${issue.detail}`,
    };
    setState(prev => ({ ...prev, errors: [newErr, ...prev.errors] }));
    addToast('Issue logged to Live error inbox', 'success');
  };

  const switcherProjects = state.projects.filter(p => !p.archived).length
    ? state.projects.filter(p => !p.archived)
    : state.projects;

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-x-hidden">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 bottom-0 z-50 lg:z-20 h-screen w-64 shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col select-none transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--accent)]">
              <Terminal className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-base tracking-tight leading-tight text-[var(--text-primary)] truncate">
                BSSShell
              </div>
              <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate">
                api.bssgroupbd.com
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden btn-ghost p-2 rounded-lg"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
          <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1">Pipeline</div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">AI Studio</span>
            <ArrowRight className="w-3 h-3 text-[var(--text-muted)]" />
            <span className="font-medium text-[var(--text-primary)]">GitHub</span>
            <ArrowRight className="w-3 h-3 text-[var(--text-muted)]" />
            <span className="font-medium text-[var(--text-primary)]">Edge</span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Workspace modules">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = state.activeModule === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setState(prev => ({ ...prev, activeModule: id }));
                  setSidebarOpen(false);
                }}
                className={`flex items-center gap-2.5 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors min-h-[40px] whitespace-nowrap ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 truncate">{label}</span>
                {id === 'errors' && (
                  <span
                    className="text-xs font-semibold tabular-nums"
                    style={{ color: openErrorCount > 0 ? 'var(--danger)' : 'var(--success)' }}
                  >
                    {openErrorCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
          <button
            type="button"
            onClick={() => setSecurityOpen(true)}
            className="w-full text-left p-2.5 rounded-lg border text-xs leading-snug transition hover:opacity-90"
            style={{
              background: 'var(--warning-soft)',
              borderColor: 'color-mix(in srgb, var(--warning) 30%, transparent)',
              color: 'var(--warning)',
            }}
          >
            <div className="flex items-center gap-1.5 font-semibold mb-0.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>Security reminder</span>
            </div>
            <span className="text-[var(--text-secondary)]">
              Keep live secrets in Cloudflare or Vercel env vars.
            </span>
          </button>
          <div className="flex items-center justify-between px-1 text-xs text-[var(--text-muted)]">
            <span>Local workspace</span>
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="hover:underline text-[var(--text-secondary)]"
            >
              Reset data
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="h-16 px-3 sm:px-6 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden btn-ghost p-2 rounded-lg shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex items-center min-w-0 shrink-0">
              <label htmlFor="global-project-switcher" className="sr-only">
                Active project
              </label>
              <Layers className="w-4 h-4 text-[var(--text-muted)] absolute left-2.5 pointer-events-none" />
              <select
                id="global-project-switcher"
                value={state.activeProjectId}
                onChange={e => {
                  const nextId = e.target.value;
                  const proj = state.projects.find(p => p.id === nextId);
                  setState(prev => {
                    let nextPayload = prev.webhookBuilder.payload;
                    if (proj) {
                      try {
                        const parsed = JSON.parse(nextPayload || '{}');
                        if (parsed && typeof parsed === 'object' && 'project' in parsed) {
                          parsed.project = proj.slug;
                          nextPayload = JSON.stringify(parsed, null, 2);
                        }
                      } catch {
                        // Leave payload as-is
                      }
                    }
                    return {
                      ...prev,
                      activeProjectId: nextId,
                      webhookBuilder: { ...prev.webhookBuilder, payload: nextPayload },
                      terminalLogs: proj
                        ? [
                            ...prev.terminalLogs,
                            {
                              ts: new Date().toISOString(),
                              level: 'info',
                              text: `Switched active context → ${proj.name} (${proj.slug})`,
                            },
                          ]
                        : prev.terminalLogs,
                    };
                  });
                }}
                className="input-base rounded-lg pl-8 pr-7 py-2 text-xs sm:text-sm font-medium max-w-[165px] sm:max-w-[280px] truncate"
              >
                {switcherProjects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.slug})
                  </option>
                ))}
              </select>
            </div>

            <div ref={searchContainerRef} className="relative hidden md:flex items-center flex-1 max-w-md">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search projects, errors, or modules..."
                aria-label="Global search"
                className="input-base rounded-lg pl-9 pr-3 py-2 text-sm w-full"
              />
              {searchOpen && searchQuery.trim() && (
                <div className="absolute top-full left-0 right-0 mt-1.5 surface-card rounded-xl p-2 z-40 max-h-80 overflow-y-auto shadow-lg">
                  {searchResults.length ? (
                    searchResults.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          r.action();
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-elevated)] flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">{r.label}</div>
                          <div className="text-xs text-[var(--text-muted)] truncate">{r.sub}</div>
                        </div>
                        <span className="text-xs font-medium text-[var(--text-muted)] shrink-0">{r.type}</span>
                      </button>
                    ))
                  ) : (
                    <div className="p-3 text-xs text-[var(--text-muted)]">No matches for &ldquo;{searchQuery}&rdquo;</div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandGatewayOpen(true)}
              className="btn-secondary rounded-lg px-2.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
              aria-label="Open Command Gateway settings"
              title="Command Gateway settings"
            >
              <KeyRound className="w-4 h-4" />
              <span className="hidden lg:inline">Gateway</span>
              <span
                className="hidden sm:inline font-mono-tabular text-[11px] font-semibold"
                style={{ color: state.commandGateway.simulateMode ? 'var(--accent-text)' : 'var(--success)' }}
              >
                {state.commandGateway.simulateMode ? 'Sim' : 'Live'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setState(prev => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))}
              className="btn-secondary rounded-lg px-2.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
              aria-label={`Switch to ${state.theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span className="hidden sm:inline">{state.theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingProject(null);
                setProjectModalOpen(true);
              }}
              className="btn-primary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">New project</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5 overflow-x-hidden">
          {/* Mobile Search */}
          <div className="relative md:hidden">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search projects, errors, logs..."
              aria-label="Mobile search"
              className="input-base rounded-lg pl-9 pr-3 py-2 text-sm w-full"
            />
          </div>

          {state.activeModule === 'overview' && (
            <OverviewView
              projects={state.projects}
              activeProjectId={state.activeProjectId}
              cloudflareAccounts={state.cloudflareAccounts}
              defaultCloudflareAccountId={state.defaultCloudflareAccountId}
              errors={state.errors}
              requestHistory={state.requestHistory}
              searchFilter={searchQuery}
              onNewProject={() => {
                setEditingProject(null);
                setProjectModalOpen(true);
              }}
              onEditProject={proj => {
                setEditingProject(proj);
                setProjectModalOpen(true);
              }}
              onOpenBackup={() => setBackupOpen(true)}
              onOpenTerminal={projectId =>
                setState(prev => ({ ...prev, activeProjectId: projectId, activeModule: 'terminal' }))
              }
              onTestHealth={async proj => {
                setState(prev => ({ ...prev, activeProjectId: proj.id }));
                addToast(`Testing health for ${proj.name}...`, 'info');
                await executeRequest({
                  project: proj,
                  method: 'GET',
                  url: `${GATEWAY_BASE}/health`,
                  simulate: state.webhookBuilder.simulateMode,
                  useServerProxy: state.webhookBuilder.useServerProxy,
                  label: 'Quick health check',
                });
              }}
              onDuplicateProject={proj => {
                const newSlug = slugify(`${proj.slug}-copy-${Math.floor(Math.random() * 90 + 10)}`);
                const copy: Project = {
                  ...proj,
                  id: uid('proj'),
                  name: `${proj.name} Copy`,
                  slug: newSlug,
                  gatewayUrl: `${GATEWAY_BASE}/${newSlug}/webhook`,
                  archived: false,
                  lastPingAt: null,
                  lastLatencyMs: null,
                  lastStatus: null,
                };
                setState(prev => ({ ...prev, projects: [...prev.projects, copy] }));
                addToast(`Duplicated as ${copy.name}`, 'success');
              }}
              onToggleArchive={proj => {
                setState(prev => ({
                  ...prev,
                  projects: prev.projects.map(p => (p.id === proj.id ? { ...p, archived: !p.archived } : p)),
                }));
                addToast(proj.archived ? `Restored ${proj.name}` : `Archived ${proj.name}`, 'info');
              }}
              onDeleteProject={projectId => {
                if (state.projects.length <= 1) {
                  addToast('Keep at least one project in the workspace', 'warning');
                  return;
                }
                const target = state.projects.find(p => p.id === projectId);
                setState(prev => {
                  const remaining = prev.projects.filter(p => p.id !== projectId);
                  return {
                    ...prev,
                    projects: remaining,
                    activeProjectId:
                      prev.activeProjectId === projectId ? remaining[0]?.id || '' : prev.activeProjectId,
                  };
                });
                if (target) addToast(`Deleted ${target.name}`, 'info');
              }}
              onOpenProjectTests={projectId =>
                setState(prev => ({ ...prev, activeProjectId: projectId, activeModule: 'tests' }))
              }
              executionMode={
                state.webhookBuilder.simulateMode
                  ? 'SIM'
                  : state.webhookBuilder.useServerProxy
                    ? 'PROXY'
                    : 'LIVE'
              }
              onChangeExecutionMode={handleChangeExecutionMode}
              matrixResults={matrixResults}
              matrixRunningKeys={matrixRunningKeys}
              matrixSweeping={matrixSweeping}
              matrixProgress={matrixProgress}
              onRunHealthMatrix={handleRunHealthMatrix}
              onClearHealthMatrix={() => {
                setMatrixResults({});
                setMatrixProgress({ done: 0, total: 0 });
              }}
              onToast={addToast}
            />
          )}

          {state.activeModule === 'terminal' && (
            <TerminalView
              project={activeProject}
              projects={state.projects}
              logs={state.terminalLogs}
              commandHistory={state.commandHistory}
              builder={state.webhookBuilder}
              commandGateway={activeAccountResolved.gateway}
              activeAccountLabel={activeAccountResolved.account?.label}
              onUpdateBuilder={(patch: Partial<WebhookBuilderState>) =>
                setState(prev => ({ ...prev, webhookBuilder: { ...prev.webhookBuilder, ...patch } }))
              }
              onOpenCommandGateway={() => setCommandGatewayOpen(true)}
              onClearLogs={() =>
                setState(prev => ({
                  ...prev,
                  terminalLogs: [{ ts: new Date().toISOString(), level: 'muted', text: 'Terminal cleared.' }],
                }))
              }
              onRunCommand={runTerminalCommand}
              onExecuteWebhook={async ({ method, url, headers, payload, label }) => {
                await executeRequest({
                  project: activeProject,
                  method,
                  url,
                  headers,
                  payload,
                  simulate: state.webhookBuilder.simulateMode,
                  useServerProxy: state.webhookBuilder.useServerProxy,
                  label,
                });
              }}
              onToast={addToast}
            />
          )}

          {state.activeModule === 'tests' && (
            <WebhookTestsView
              project={activeProject}
              customTests={state.customWebhookTests}
              results={state.webhookTestResults}
              runs={state.webhookTestRuns}
              mode={state.webhookBuilder.simulateMode ? 'SIM' : state.webhookBuilder.useServerProxy ? 'PROXY' : 'LIVE'}
              onChangeMode={nextMode =>
                setState(prev => ({
                  ...prev,
                  webhookBuilder: {
                    ...prev.webhookBuilder,
                    simulateMode: nextMode === 'SIM',
                    useServerProxy: nextMode === 'PROXY',
                  },
                }))
              }
              onRunTest={async (tc: WebhookTestCase) => {
                const outcome = await executeRequest({
                  project: activeProject,
                  method: tc.method,
                  url: tc.url,
                  headers: tc.headers,
                  payload: tc.body ?? null,
                  simulate: state.webhookBuilder.simulateMode,
                  useServerProxy: state.webhookBuilder.useServerProxy,
                  label: `Unit test: ${tc.name}`,
                });
                const evaluated: WebhookTestResult = evaluateTestAssertion(tc, outcome);
                setState(prev => ({
                  ...prev,
                  webhookTestResults: { ...prev.webhookTestResults, [tc.id]: evaluated },
                }));
                addToast(
                  `${evaluated.passed ? 'PASS' : 'FAIL'}: ${tc.name}`,
                  evaluated.passed ? 'success' : 'error',
                );
                return evaluated;
              }}
              onRunSuite={async (tests: WebhookTestCase[]) => {
                if (!activeProject || !tests.length) return;
                const mode: 'SIM' | 'PROXY' | 'LIVE' = state.webhookBuilder.simulateMode
                  ? 'SIM'
                  : state.webhookBuilder.useServerProxy
                    ? 'PROXY'
                    : 'LIVE';
                const collected: WebhookTestResult[] = [];
                for (const tc of tests) {
                  const outcome = await executeRequest({
                    project: activeProject,
                    method: tc.method,
                    url: tc.url,
                    headers: tc.headers,
                    payload: tc.body ?? null,
                    simulate: mode === 'SIM',
                    useServerProxy: mode === 'PROXY',
                    label: `Suite test: ${tc.name}`,
                  });
                  const evaluated = evaluateTestAssertion(tc, outcome);
                  collected.push(evaluated);
                  setState(prev => ({
                    ...prev,
                    webhookTestResults: { ...prev.webhookTestResults, [tc.id]: evaluated },
                  }));
                }
                const passed = collected.filter(r => r.passed).length;
                const failed = collected.length - passed;
                const avgLatencyMs = Math.round(
                  collected.reduce((sum, r) => sum + r.latencyMs, 0) / collected.length,
                );
                const runRecord: WebhookTestSuiteRun = {
                  id: uid('run'),
                  projectId: activeProject.id,
                  projectSlug: activeProject.slug,
                  ranAt: new Date().toISOString(),
                  mode,
                  total: collected.length,
                  passed,
                  failed,
                  avgLatencyMs,
                };
                setState(prev => ({
                  ...prev,
                  webhookTestRuns: [runRecord, ...prev.webhookTestRuns].slice(0, 30),
                }));
                addToast(
                  `Passed ${passed}/${collected.length} webhook tests`,
                  failed === 0 ? 'success' : 'warning',
                );
              }}
              onResetResults={testIds =>
                setState(prev => {
                  const next = { ...prev.webhookTestResults };
                  testIds.forEach(id => {
                    delete next[id];
                  });
                  return { ...prev, webhookTestResults: next };
                })
              }
              onAddCustomTest={tc => {
                setState(prev => ({
                  ...prev,
                  customWebhookTests: [...prev.customWebhookTests, tc],
                }));
                addToast(`Added test "${tc.name}"`, 'success');
              }}
              onDeleteCustomTest={id => {
                setState(prev => {
                  const nextResults = { ...prev.webhookTestResults };
                  delete nextResults[id];
                  return {
                    ...prev,
                    customWebhookTests: prev.customWebhookTests.filter(t => t.id !== id),
                    webhookTestResults: nextResults,
                  };
                });
                addToast('Custom test deleted', 'info');
              }}
              onToast={addToast}
            />
          )}

          {state.activeModule === 'errors' && (
            <ErrorInboxView
              errors={state.errors}
              projects={state.projects}
              activeProjectId={state.activeProjectId}
              searchFilter={searchQuery}
              onAddSample={() => {
                const sample: ErrorItem = {
                  id: uid('err'),
                  projectId: activeProject?.id || state.projects[0]?.id || 'proj_minmax',
                  severity: 'error',
                  title: 'Hydration failed because initial UI does not match server',
                  source: 'Next.js',
                  stackHint: 'Next.js',
                  issueType: 'Runtime Bug',
                  count: 2,
                  status: 'open',
                  lastSeen: new Date().toISOString(),
                  message: 'Text content does not match server-rendered HTML (localStorage theme read during SSR).',
                  stack: `Error: Hydration failed because the initial UI does not match what was rendered on the server.\n  at ThemeToggle (components/ThemeToggle.tsx:12:9)\n  at Topbar (components/Topbar.tsx:41:7)`,
                };
                setState(prev => ({ ...prev, errors: [sample, ...prev.errors] }));
                addToast('Sample error added to inbox', 'info');
              }}
              onAddRawError={item => {
                const newErr: ErrorItem = {
                  id: uid('err'),
                  projectId: activeProject?.id || state.projects[0]?.id || 'proj_minmax',
                  ...item,
                  status: 'open',
                  lastSeen: new Date().toISOString(),
                };
                setState(prev => ({ ...prev, errors: [newErr, ...prev.errors] }));
                addToast('Error added to inbox', 'success');
              }}
              onSendToAdvisor={err => {
                const proj = state.projects.find(p => p.id === err.projectId) || activeProject;
                const nextDraft = {
                  ...state.advisorDraft,
                  issueType: err.issueType || 'Runtime Bug',
                  stack: err.stackHint || 'React/Vite',
                  errorLog: `${err.title}\n${err.message}\n\n${err.stack}`,
                };
                nextDraft.lastAnalysis = analyzeBug(nextDraft, proj);
                setState(prev => ({
                  ...prev,
                  activeProjectId: err.projectId,
                  advisorDraft: nextDraft,
                  activeModule: 'advisor',
                }));
                addToast('Error loaded into Bug Fix Advisor', 'success');
              }}
              onToggleResolved={id =>
                setState(prev => ({
                  ...prev,
                  errors: prev.errors.map(e =>
                    e.id === id ? { ...e, status: e.status === 'open' ? 'resolved' : 'open' } : e,
                  ),
                }))
              }
              onDismiss={id => {
                setState(prev => ({ ...prev, errors: prev.errors.filter(e => e.id !== id) }));
                addToast('Error dismissed', 'info');
              }}
              onToast={addToast}
            />
          )}

          {state.activeModule === 'advisor' && (
            <AdvisorView
              project={activeProject}
              draft={state.advisorDraft}
              commandGateway={activeAccountResolved.gateway}
              activeAccountLabel={activeAccountResolved.account?.label}
              onUpdateDraft={patch =>
                setState(prev => ({ ...prev, advisorDraft: { ...prev.advisorDraft, ...patch } }))
              }
              onRunLiveDiagnose={runLiveAiDiagnose}
              onOpenCommandGateway={() => setCommandGatewayOpen(true)}
              onCallProxy={async (url, payload) => {
                addToast('Calling external proxy endpoint...', 'info');
                const res = await executeRequest({
                  project: activeProject,
                  method: 'POST',
                  url,
                  headers: { 'Content-Type': 'application/json' },
                  payload,
                  simulate: false,
                  useServerProxy: true,
                  label: 'External diagnosis proxy',
                });
                if (res.status >= 200 && res.status < 300) {
                  addToast('Proxy responded — inspect Request history', 'success');
                } else {
                  addToast(`Proxy returned HTTP ${res.status || 'network error'}`, 'warning');
                }
              }}
              onToast={addToast}
            />
          )}

          {state.activeModule === 'video' && (
            <VideoAnalyzerView
              history={state.videoHistory}
              onSaveAnalysis={(record: VideoAnalysisRecord) =>
                setState(prev => ({ ...prev, videoHistory: [record, ...prev.videoHistory].slice(0, 20) }))
              }
              onDeleteRecord={id =>
                setState(prev => ({ ...prev, videoHistory: prev.videoHistory.filter(v => v.id !== id) }))
              }
              onLogIssueToInbox={handleLogVideoIssue}
              onToast={addToast}
            />
          )}

          {state.activeModule === 'uiux' && (
            <UiUxView
              checklist={state.uiChecklist}
              contrast={state.contrast}
              designPrompt={state.designPrompt}
              onToggleCheck={(key, val) =>
                setState(prev => ({ ...prev, uiChecklist: { ...prev.uiChecklist, [key]: val } }))
              }
              onUpdateContrast={(fg, bg) => setState(prev => ({ ...prev, contrast: { fg, bg } }))}
              onUpdateDesignPrompt={patch =>
                setState(prev => ({ ...prev, designPrompt: { ...prev.designPrompt, ...patch } }))
              }
              onToast={addToast}
            />
          )}

          {state.activeModule === 'gateway' && (
            <GatewayView
              projects={state.projects}
              activeProject={activeProject}
              cloudflareAccounts={state.cloudflareAccounts}
              defaultCloudflareAccountId={state.defaultCloudflareAccountId}
              activeTab={state.gatewayTab}
              envChecked={state.envChecked}
              onChangeTab={tab => setState(prev => ({ ...prev, gatewayTab: tab }))}
              onToggleEnv={(name, checked) =>
                setState(prev => ({ ...prev, envChecked: { ...prev.envChecked, [name]: checked } }))
              }
              onToast={addToast}
            />
          )}

          {state.activeModule === 'release' && (
            <ReleaseView
              project={activeProject}
              gate={activeGate}
              onToggleCheck={(key, checked) =>
                updateActiveGate(g => ({ ...g, checklist: { ...g.checklist, [key]: checked } }))
              }
              onUpdateNotes={rollbackNotes => updateActiveGate(g => ({ ...g, rollbackNotes }))}
              onAddDeploy={entry => {
                updateActiveGate(g => ({
                  ...g,
                  deploys: [
                    { id: uid('dep'), ...entry, ts: new Date().toISOString(), rolledBack: false },
                    ...g.deploys,
                  ],
                }));
                addToast('Deploy note logged', 'success');
              }}
              onToggleRollback={id =>
                updateActiveGate(g => ({
                  ...g,
                  deploys: g.deploys.map(d => (d.id === id ? { ...d, rolledBack: !d.rolledBack } : d)),
                }))
              }
              onDeleteDeploy={id =>
                updateActiveGate(g => ({ ...g, deploys: g.deploys.filter(d => d.id !== id) }))
              }
            />
          )}

          {state.activeModule === 'history' && (
            <HistoryView
              history={state.requestHistory}
              projects={state.projects}
              activeProject={activeProject}
              terminalLogs={state.terminalLogs}
              errors={state.errors}
              webhookTestRuns={state.webhookTestRuns}
              searchFilter={searchQuery}
              onClear={() => {
                setState(prev => ({ ...prev, requestHistory: [] }));
                addToast('Request history cleared', 'info');
              }}
              onReplay={async r => {
                const proj = state.projects.find(p => p.id === r.projectId) || activeProject;
                await executeRequest({
                  project: proj,
                  method: r.method,
                  url: r.url,
                  headers: r.headers,
                  payload: r.payload,
                  simulate: r.mode === 'SIM',
                  useServerProxy: r.mode === 'PROXY',
                  label: 'Replay',
                });
                addToast('Request replayed', 'success');
              }}
              onToast={addToast}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <ProjectModal
        open={projectModalOpen}
        project={editingProject}
        existingProjects={state.projects}
        cloudflareAccounts={state.cloudflareAccounts}
        defaultCloudflareAccountId={state.defaultCloudflareAccountId}
        onClose={() => setProjectModalOpen(false)}
        onSave={handleSaveProject}
        onToast={addToast}
      />

      <BackupModal
        open={backupOpen}
        state={state}
        onClose={() => setBackupOpen(false)}
        onRestore={parsed => {
          const def = getDefaultState();
          const legacyGateway: CommandGatewaySettings = {
            ...def.commandGateway,
            ...(parsed.commandGateway || {}),
          };
          const { accounts, defaultAccountId } = ensureCloudflareAccounts({
            cloudflareAccounts: parsed.cloudflareAccounts,
            defaultCloudflareAccountId: parsed.defaultCloudflareAccountId,
            commandGateway: legacyGateway,
          });
          const defaultAcc = accounts.find(a => a.id === defaultAccountId) || accounts[0];
          setState({
            ...def,
            ...parsed,
            cloudflareAccounts: accounts,
            defaultCloudflareAccountId: defaultAccountId,
            commandGateway: {
              ...legacyGateway,
              gatewayUrl: defaultAcc?.gatewayUrl || legacyGateway.gatewayUrl,
              fallbackUrl: defaultAcc?.fallbackUrl ?? legacyGateway.fallbackUrl,
              useFallback: defaultAcc?.useFallback ?? legacyGateway.useFallback,
              token: defaultAcc?.token || legacyGateway.token,
              persistToken: defaultAcc?.persistToken ?? legacyGateway.persistToken,
            },
          });
        }}
        onToast={addToast}
      />

      <SecurityModal open={securityOpen} onClose={() => setSecurityOpen(false)} />

      <CommandGatewayModal
        open={commandGatewayOpen}
        settings={state.commandGateway}
        accounts={state.cloudflareAccounts}
        defaultAccountId={state.defaultCloudflareAccountId}
        projects={state.projects}
        initialAccountId={activeAccountResolved.account?.id}
        onClose={() => setCommandGatewayOpen(false)}
        onSave={({ simulateMode, autoAlert, accounts, defaultAccountId }) => {
          const validIds = new Set(accounts.map(a => a.id));
          const defaultAcc = accounts.find(a => a.id === defaultAccountId) || accounts[0];
          const syncedGateway: CommandGatewaySettings = {
            gatewayUrl: defaultAcc?.gatewayUrl || state.commandGateway.gatewayUrl,
            fallbackUrl: defaultAcc?.fallbackUrl || '',
            useFallback: Boolean(defaultAcc?.useFallback && defaultAcc?.fallbackUrl),
            token: defaultAcc?.token || '',
            persistToken: Boolean(defaultAcc?.persistToken),
            simulateMode,
            autoAlert,
          };
          setState(prev => {
            const nextProjects = prev.projects.map(p =>
              p.cloudflareAccountId && !validIds.has(p.cloudflareAccountId)
                ? { ...p, cloudflareAccountId: defaultAccountId }
                : p,
            );
            const activeProj = nextProjects.find(p => p.id === prev.activeProjectId) || nextProjects[0] || null;
            const nextActiveResolved = resolveEffectiveCommandGateway(
              syncedGateway,
              activeProj,
              accounts,
              defaultAccountId,
            );
            return {
              ...prev,
              projects: nextProjects,
              cloudflareAccounts: accounts,
              defaultCloudflareAccountId: defaultAccountId,
              commandGateway: syncedGateway,
              advisorDraft: {
                ...prev.advisorDraft,
                proxyUrl: deriveAiDiagnoseUrl(resolveCommandTargetUrl(nextActiveResolved.gateway)),
              },
            };
          });
        }}
        onOpenSecretsChecklist={() =>
          setState(prev => ({ ...prev, activeModule: 'gateway', gatewayTab: 'secrets' }))
        }
        onToast={addToast}
      />

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset workspace data?"
        footer={
          <>
            <button
              type="button"
              onClick={() => setResetOpen(false)}
              className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.removeItem(COMMAND_TOKEN_SESSION_KEY);
                  sessionStorage.removeItem(CF_ACCOUNT_TOKENS_SESSION_KEY);
                } catch {
                  // Ignore storage errors
                }
                setState(getDefaultState());
                setResetOpen(false);
                addToast('Workspace reset to defaults', 'success');
              }}
              className="btn-danger rounded-lg px-4 py-2 text-sm font-semibold"
            >
              Reset workspace
            </button>
          </>
        }
      >
        <p className="text-sm text-[var(--text-secondary)]">
          This restores the default MinMax Family and BSS Group Core projects, sample errors, and clears custom logs in
          local storage.
        </p>
      </Modal>

      <ToastContainer toasts={toasts} onDismiss={id => setToasts(prev => prev.filter(t => t.id !== id))} />
    </div>
  );
}
