export type ModuleId =
  | 'overview'
  | 'terminal'
  | 'tests'
  | 'errors'
  | 'advisor'
  | 'video'
  | 'uiux'
  | 'gateway'
  | 'release'
  | 'history';

export type ProjectEnv = 'prod' | 'staging' | 'dev';

export interface Project {
  id: string;
  name: string;
  slug: string;
  gatewayUrl: string;
  fallbackWorkerUrl: string;
  erpTargetUrl: string;
  verifyToken: string;
  webhookSecret: string;
  githubUrl: string;
  githubRepo?: string;
  defaultWorkflow?: string;
  cloudflareAccountId?: string;
  env: ProjectEnv;
  status: 'active' | 'paused';
  archived: boolean;
  lastPingAt: string | null;
  lastLatencyMs: number | null;
  lastStatus: number | null;
  notes: string;
}

export interface CloudflareAccountProfile {
  id: string;
  label: string;
  accountHint?: string;
  gatewayUrl: string;
  fallbackUrl: string;
  useFallback: boolean;
  token: string;
  errorIngestToken?: string;
  persistToken: boolean;
}

export interface CommandGatewaySettings {
  gatewayUrl: string;
  fallbackUrl: string;
  useFallback: boolean;
  token: string;
  simulateMode: boolean;
  autoAlert: boolean;
  persistToken: boolean;
}

export type AiDiagnosisSeverity = 'critical' | 'error' | 'warning' | 'info';

export interface AiDiagnosisResponse {
  rootCause: string;
  severity: AiDiagnosisSeverity;
  patchStrategy: string[];
  fixedSnippet: string;
  aiStudioPrompt: string;
}

export type LogLevel = 'cmd' | 'success' | 'warning' | 'error' | 'info' | 'system' | 'muted' | 'output';

export interface TerminalLog {
  ts: string;
  level: LogLevel;
  text: string;
}

export type ErrorSeverity = 'critical' | 'error' | 'warning';
export type ErrorStatus = 'open' | 'resolved';

export interface ErrorItem {
  id: string;
  projectId: string;
  severity: ErrorSeverity;
  title: string;
  source: string;
  stackHint: string;
  issueType: string;
  count: number;
  status: ErrorStatus;
  lastSeen: string;
  message: string;
  stack: string;
}

export interface RequestRecord {
  id: string;
  projectId: string | null;
  method: string;
  url: string;
  status: number;
  mode: 'SIM' | 'LIVE' | 'PROXY';
  latencyMs: number;
  ts: string;
  headers: Record<string, string>;
  payload: string | null;
  response: string;
}

export interface BugAnalysis {
  findings: string[];
  patchSteps: string[];
  aiStudioPrompt: string;
  githubIssue: string;
  analyzedAt: string;
  severity?: AiDiagnosisSeverity;
  fixedSnippet?: string;
  source?: 'local' | 'live-ai' | 'sim-ai';
}

export interface AdvisorDraft {
  issueType: string;
  stack: string;
  errorLog: string;
  codeSnippet: string;
  proxyUrl: string;
  promptTarget: 'aistudio' | 'github';
  lastAnalysis: BugAnalysis | null;
}

export interface HeaderEntry {
  key: string;
  value: string;
}

export interface WebhookBuilderState {
  template: string;
  customHeadersEnabled: boolean;
  customHeaders: HeaderEntry[];
  payload: string;
  simulateMode: boolean;
  useFallback: boolean;
  useServerProxy: boolean;
}

export interface DeployEntry {
  id: string;
  tag: string;
  target: string;
  note: string;
  ts: string;
  rolledBack: boolean;
}

export interface ReleaseGateState {
  checklist: Record<string, boolean>;
  deploys: DeployEntry[];
  rollbackNotes: string;
}

export interface DesignPromptState {
  section: string;
  aesthetic: string;
  stack: string;
  dualTheme: boolean;
  mobileFirst: boolean;
  notes: string;
}

export interface VideoHighlight {
  timestamp: string;
  title: string;
  detail: string;
  category: string;
}

export interface VideoDetectedIssue {
  severity: string;
  title: string;
  detail: string;
  timestamp: string;
}

export interface VideoAnalysisResult {
  summary: string;
  highlights: VideoHighlight[];
  actionItems: string[];
  detectedIssues: VideoDetectedIssue[];
}

export interface VideoAnalysisRecord {
  id: string;
  fileName: string;
  preset: string;
  model: string;
  analyzedAt: string;
  analysis: VideoAnalysisResult;
}

export type WebhookTestStatus = 'pending' | 'running' | 'pass' | 'fail';

export interface WebhookTestCase {
  id: string;
  projectId: string | 'all';
  name: string;
  description: string;
  method: 'GET' | 'POST' | 'OPTIONS';
  url: string;
  headers?: Record<string, string>;
  body?: string | null;
  expectedStatus: number[];
  expectedBodyIncludes?: string;
  isCustom?: boolean;
}

export interface WebhookTestResult {
  testId: string;
  testName: string;
  method: string;
  url: string;
  passed: boolean;
  actualStatus: number;
  expectedDesc: string;
  detail: string;
  latencyMs: number;
  mode: 'SIM' | 'LIVE' | 'PROXY';
  responseText: string;
  ranAt: string;
}

export interface WebhookTestSuiteRun {
  id: string;
  projectId: string;
  projectSlug: string;
  mode: 'SIM' | 'LIVE' | 'PROXY';
  total: number;
  passed: number;
  failed: number;
  avgLatencyMs: number;
  ranAt: string;
}

export interface WorkspaceState {
  theme: 'dark' | 'light';
  activeModule: ModuleId;
  activeProjectId: string;
  projects: Project[];
  terminalLogs: TerminalLog[];
  commandHistory: string[];
  errors: ErrorItem[];
  requestHistory: RequestRecord[];
  uiChecklist: Record<string, boolean>;
  envChecked: Record<string, boolean>;
  releaseGates: Record<string, ReleaseGateState>;
  advisorDraft: AdvisorDraft;
  webhookBuilder: WebhookBuilderState;
  gatewayTab: 'worker' | 'vercel' | 'env' | 'secrets';
  contrast: { fg: string; bg: string };
  designPrompt: DesignPromptState;
  videoHistory: VideoAnalysisRecord[];
  customWebhookTests: WebhookTestCase[];
  webhookTestResults: Record<string, WebhookTestResult>;
  webhookTestRuns: WebhookTestSuiteRun[];
  commandGateway: CommandGatewaySettings;
  cloudflareAccounts: CloudflareAccountProfile[];
  defaultCloudflareAccountId: string;
}
