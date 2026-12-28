import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  CircleDashed,
  FlaskConical,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Project,
  WebhookTestCase,
  WebhookTestResult,
  WebhookTestSuiteRun,
} from '../types';
import { GATEWAY_BASE, uid } from '../utils/bssLogic';
import { fmtDateTime, fmtTime } from '../utils/formatters';
import {
  buildSuccessVsLatencyFromResults,
  buildSuccessVsLatencyFromRuns,
  buildSuiteRunLatencySeries,
  computeWebhookTestStatusCounts,
  filterSuiteRuns,
  filterWebhookTests,
  getDefaultWebhookTestSuite,
  type SuiteRunStatusFilter,
  type WebhookTestLatencyFilter,
  type WebhookTestMethodFilter,
  type WebhookTestStatusFilter,
} from '../utils/webhookTests';
import { SuiteLatencyChart } from './SuiteLatencyChart';
import { SuccessRateLatencyChart } from './SuccessRateLatencyChart';
import { Modal } from './Modal';

interface WebhookTestsViewProps {
  project: Project | null;
  customTests: WebhookTestCase[];
  results: Record<string, WebhookTestResult>;
  runs: WebhookTestSuiteRun[];
  mode: 'SIM' | 'PROXY' | 'LIVE';
  onChangeMode: (mode: 'SIM' | 'PROXY' | 'LIVE') => void;
  onRunTest: (testCase: WebhookTestCase) => Promise<WebhookTestResult>;
  onRunSuite: (tests: WebhookTestCase[]) => Promise<void>;
  onResetResults: (testIds: string[]) => void;
  onAddCustomTest: (testCase: WebhookTestCase) => void;
  onDeleteCustomTest: (id: string) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function WebhookTestsView({
  project,
  customTests,
  results,
  runs,
  mode,
  onChangeMode,
  onRunTest,
  onRunSuite,
  onResetResults,
  onAddCustomTest,
  onDeleteCustomTest,
  onToast,
}: WebhookTestsViewProps) {
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set());
  const [suiteRunning, setSuiteRunning] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);

  // Search and filtering state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<WebhookTestStatusFilter>('all');
  const [methodFilter, setMethodFilter] = useState<WebhookTestMethodFilter>('all');
  const [latencyFilter, setLatencyFilter] = useState<WebhookTestLatencyFilter>('all');
  const [runStatusFilter, setRunStatusFilter] = useState<SuiteRunStatusFilter>('all');
  const [runLatencyFilter, setRunLatencyFilter] = useState<WebhookTestLatencyFilter>('all');

  // Row completion flash state
  const [flashMap, setFlashMap] = useState<Record<string, { status: 'pass' | 'fail'; seq: number }>>({});

  // Add custom test form state
  const [newName, setNewName] = useState('');
  const [newMethod, setNewMethod] = useState<'GET' | 'POST' | 'OPTIONS'>('POST');
  const [newUrl, setNewUrl] = useState('');
  const [newExpectedStatus, setNewExpectedStatus] = useState('200');
  const [newBodyIncludes, setNewBodyIncludes] = useState('');
  const [newBody, setNewBody] = useState('{"event":"custom.test"}');

  // Reset transient filters/flashes when active project changes
  useEffect(() => {
    setFlashMap({});
    setRunStatusFilter('all');
    setRunLatencyFilter('all');
  }, [project?.id]);

  if (!project) {
    return (
      <div className="surface-card rounded-xl p-8 text-sm text-[var(--text-secondary)]">
        Select or create a project to run webhook endpoint unit tests.
      </div>
    );
  }

  const defaultTests = getDefaultWebhookTestSuite(project);
  const scopedCustom = customTests.filter(t => t.projectId === project.id || t.projectId === 'all');
  const allTests = [...defaultTests, ...scopedCustom];

  const statusCounts = computeWebhookTestStatusCounts(allTests, results);
  const filteredTests = filterWebhookTests(allTests, results, {
    query: searchQuery,
    status: statusFilter,
    method: methodFilter,
    latency: latencyFilter,
  });
  const hasActiveFilters =
    searchQuery.trim() !== '' || statusFilter !== 'all' || methodFilter !== 'all' || latencyFilter !== 'all';

  const evaluated = allTests.map(t => results[t.id]).filter(Boolean);
  const passedCount = evaluated.filter(r => r.passed).length;
  const failedCount = evaluated.filter(r => !r.passed).length;
  const passRate = evaluated.length ? Math.round((passedCount / evaluated.length) * 100) : null;
  const avgLatency = evaluated.length
    ? Math.round(evaluated.reduce((sum, r) => sum + r.latencyMs, 0) / evaluated.length)
    : 0;

  const projectRuns = runs.filter(r => r.projectId === project.id);
  const filteredRuns = filterSuiteRuns(projectRuns, runStatusFilter, runLatencyFilter);
  const hasRunFilters = runStatusFilter !== 'all' || runLatencyFilter !== 'all';
  const runLatencySummary = buildSuiteRunLatencySeries(project.id, runs);
  const runsDistributionSummary = buildSuccessVsLatencyFromRuns(project.id, runs);
  const resultsDistributionSummary = buildSuccessVsLatencyFromResults(allTests, results);

  const triggerRowFlash = (updates: Array<{ id: string; passed: boolean }>) => {
    setFlashMap(prev => {
      const next = { ...prev };
      for (const u of updates) {
        next[u.id] = { status: u.passed ? 'pass' : 'fail', seq: (prev[u.id]?.seq ?? 0) + 1 };
      }
      return next;
    });
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setMethodFilter('all');
    setLatencyFilter('all');
  };

  const handleRunSingle = async (tc: WebhookTestCase) => {
    setRunningIds(prev => new Set(prev).add(tc.id));
    try {
      const outcome = await onRunTest(tc);
      triggerRowFlash([{ id: tc.id, passed: outcome.passed }]);
    } finally {
      setRunningIds(prev => {
        const next = new Set(prev);
        next.delete(tc.id);
        return next;
      });
    }
  };

  const handleRunAll = async () => {
    if (suiteRunning) return;
    setSuiteRunning(true);
    setRunningIds(new Set(allTests.map(t => t.id)));
    try {
      await onRunSuite(allTests);
      triggerRowFlash(allTests.map(tc => ({ id: tc.id, passed: true })));
    } finally {
      setRunningIds(new Set());
      setSuiteRunning(false);
    }
  };

  const handleCreateCustom = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const targetUrl = newUrl.trim() || project.gatewayUrl || `${GATEWAY_BASE}/${project.slug}/webhook`;
    if (!trimmedName) {
      onToast('Test name is required', 'warning');
      return;
    }
    if (!/^https:\/\//i.test(targetUrl)) {
      onToast('Endpoint URL must start with https://', 'error');
      return;
    }
    const parsedStatuses = newExpectedStatus
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n) && n >= 100 && n <= 599);
    if (!parsedStatuses.length) {
      onToast('Provide at least one valid HTTP status code (e.g. 200 or 200, 204)', 'error');
      return;
    }
    if (newMethod === 'POST' && newBody.trim()) {
      try {
        JSON.parse(newBody);
      } catch {
        onToast('Custom POST body must be valid JSON', 'error');
        return;
      }
    }

    onAddCustomTest({
      id: uid('ut_custom'),
      projectId: project.id,
      name: trimmedName,
      description: `Custom ${newMethod} assertion against ${targetUrl}`,
      method: newMethod,
      url: targetUrl,
      headers: newMethod === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: newMethod === 'POST' ? newBody.trim() || null : null,
      expectedStatus: parsedStatuses,
      expectedBodyIncludes: newBodyIncludes.trim() || undefined,
      isCustom: true,
    });

    setNewName('');
    setNewUrl('');
    setNewExpectedStatus('200');
    setNewBodyIncludes('');
    setAddModalOpen(false);
    onToast(`Added custom test "${trimmedName}"`, 'success');
  };

  const statusTabs: Array<{ value: WebhookTestStatusFilter; label: string; count: number }> = [
    { value: 'all', label: 'All', count: statusCounts.all },
    { value: 'pass', label: 'Pass', count: statusCounts.pass },
    { value: 'fail', label: 'Fail', count: statusCounts.fail },
    { value: 'pending', label: 'Pending', count: statusCounts.pending },
  ];

  const filterKey = `${project.id}-${statusFilter}-${methodFilter}-${latencyFilter}`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Webhook unit tests — {project.name}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Automated endpoint assertions for{' '}
            <code className="font-mono-tabular text-[13px] text-[var(--text-primary)]">{project.gatewayUrl}</code>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div
            className="inline-flex rounded-lg p-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            role="group"
            aria-label="Test execution mode"
          >
            {(
              [
                ['SIM', 'Simulate'],
                ['PROXY', 'Proxy'],
                ['LIVE', 'Live'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeMode(m)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === m
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setNewUrl(project.gatewayUrl);
              setAddModalOpen(true);
            }}
            className="btn-secondary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add test
          </button>

          <button
            type="button"
            disabled={suiteRunning}
            onClick={handleRunAll}
            className="btn-primary rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {suiteRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {suiteRunning ? 'Running suite...' : 'Run all tests'}
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="surface-card rounded-xl grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-r border-[var(--border-subtle)] lg:border-b-0">
          <div className="text-xs font-medium text-[var(--text-muted)]">Test cases</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">{allTests.length}</div>
          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            {scopedCustom.length} custom added
          </div>
        </div>
        <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)]">
          <div className="text-xs font-medium text-[var(--text-muted)]">Passed / failed</div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            <span style={{ color: 'var(--success)' }}>{passedCount}</span>
            <span className="text-[var(--text-muted)] mx-1 font-normal">/</span>
            <span style={{ color: failedCount > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>{failedCount}</span>
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            {evaluated.length} executed
          </div>
        </div>
        <div className="p-4 sm:p-5 border-r border-[var(--border-subtle)]">
          <div className="text-xs font-medium text-[var(--text-muted)]">Pass rate</div>
          <div
            className="text-2xl font-bold mt-1 tabular-nums"
            style={{
              color:
                passRate === null
                  ? 'var(--text-muted)'
                  : passRate === 100
                    ? 'var(--success)'
                    : passRate >= 60
                      ? 'var(--warning)'
                      : 'var(--danger)',
            }}
          >
            {passRate === null ? '—' : `${passRate}%`}
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1">Mode: {mode}</div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[var(--text-muted)]">Avg test latency</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {avgLatency}
            <span className="text-sm font-medium text-[var(--text-muted)] ml-1">ms</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFlashMap({});
              onResetResults(allTests.map(t => t.id));
            }}
            className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 mt-1"
          >
            <RotateCcw className="w-3 h-3" />
            Reset results
          </button>
        </div>
      </div>

      {/* Suite Latency Trend Line Chart */}
      <SuiteLatencyChart projectId={project.id} summary={runLatencySummary} />

      {/* Success Rate vs. Latency Distribution Chart */}
      <SuccessRateLatencyChart
        projectId={project.id}
        runsSummary={runsDistributionSummary}
        resultsSummary={resultsDistributionSummary}
      />

      {/* Test Cases List */}
      <section className="surface-card rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] inline-flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[var(--accent)]" />
              Active endpoint assertions
            </h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {hasActiveFilters
                ? `Showing ${filteredTests.length} of ${allTests.length}`
                : `${projectRuns.length} suite run${projectRuns.length === 1 ? '' : 's'}`}
            </span>
          </div>

          {/* Search & Status Filter Toolbar */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search assertions, endpoints, HTTP status, or errors..."
                aria-label="Search webhook assertions"
                className="input-base rounded-lg pl-8 pr-8 py-1.5 text-xs sm:text-sm w-full"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear assertion search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-lg p-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] overflow-x-auto max-w-full"
                role="group"
                aria-label="Filter assertions by status"
              >
                {statusTabs.map(tab => {
                  const active = statusFilter === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusFilter(tab.value)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`text-[10px] font-mono-tabular ${
                          tab.value === 'fail' && tab.count > 0
                            ? 'text-[var(--danger)] font-semibold'
                            : tab.value === 'pass' && tab.count > 0
                              ? 'text-[var(--success)] font-semibold'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <select
                value={methodFilter}
                onChange={e => setMethodFilter(e.target.value as WebhookTestMethodFilter)}
                aria-label="Filter assertions by HTTP method"
                className="input-base rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular shrink-0"
              >
                <option value="all">All methods</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="OPTIONS">OPTIONS</option>
              </select>

              <select
                value={latencyFilter}
                onChange={e => setLatencyFilter(e.target.value as WebhookTestLatencyFilter)}
                aria-label="Filter assertions by latency range"
                data-testid="webhook-latency-filter"
                className="input-base rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular shrink-0"
              >
                <option value="all">All latency</option>
                <option value="lt100">&lt;100ms</option>
                <option value="lt500">&lt;500ms</option>
                <option value="gte500">&ge;500ms</option>
              </select>
            </div>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {filteredTests.length > 0 ? (
            filteredTests.map((tc, idx) => {
              const res = results[tc.id];
              const isRunning = runningIds.has(tc.id);
              const statusKey = isRunning ? 'running' : res ? (res.passed ? 'pass' : 'fail') : 'pending';
              const flash = flashMap[tc.id];
              const staggerClass = `row-stagger-${Math.min(idx, 7)}`;
              const badgeClasses = isRunning
                ? 'bg-[var(--info-soft)] text-[var(--info)] border-[var(--info)]/25'
                : res
                  ? res.passed
                    ? 'bg-[var(--success-soft)] text-[var(--success)] border-[var(--success)]/30'
                    : 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger)]/30'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]';

              return (
                <div
                  key={`${filterKey}-${tc.id}`}
                  data-status={statusKey}
                  data-testid={`webhook-test-row-${tc.id}`}
                  className={`test-row-enter ${staggerClass} p-4 sm:px-5 pl-5 space-y-2.5 hover:bg-[var(--bg-elevated)]/35`}
                >
                  {flash && !isRunning && (
                    <div
                      key={`${tc.id}-flash-${flash.seq}`}
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 ${
                        statusKey === 'fail' ? 'test-row-flash-fail' : 'test-row-flash-pass'
                      }`}
                    />
                  )}
                  <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center flex-wrap gap-2">
                        {/* Animated Pass/Fail/Running/Pending status badge */}
                        <span
                          key={`${tc.id}-${statusKey}`}
                          data-status={statusKey}
                          className={`status-badge status-badge-pop inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${badgeClasses}`}
                        >
                          {isRunning ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Running
                            </>
                          ) : res ? (
                            <>
                              {res.passed ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <XCircle className="w-3 h-3" />
                              )}
                              {res.passed ? 'Pass' : 'Fail'}
                            </>
                          ) : (
                            <>
                              <CircleDashed className="w-3 h-3" />
                              Pending
                            </>
                          )}
                        </span>

                        <span className="font-mono-tabular text-xs font-semibold text-[var(--accent-text)]">
                          {tc.method}
                        </span>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{tc.name}</h3>
                      </div>

                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{tc.description}</p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                        <span>Expects HTTP {tc.expectedStatus.join(' / ')}</span>
                        {tc.expectedBodyIncludes && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              includes{' '}
                              {tc.expectedBodyIncludes.startsWith('"') && tc.expectedBodyIncludes.endsWith('"')
                                ? tc.expectedBodyIncludes
                                : `"${tc.expectedBodyIncludes}"`}
                            </span>
                          </>
                        )}
                        {res && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--text-secondary)] font-semibold">{res.latencyMs}ms</span>
                            <span aria-hidden="true">·</span>
                            <span>{fmtTime(res.ranAt)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isRunning || suiteRunning}
                        onClick={() => handleRunSingle(tc)}
                        className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Run
                      </button>
                      {tc.isCustom && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomTest(tc.id)}
                          className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)]"
                          aria-label={`Delete custom test ${tc.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {res && (
                    <details className="relative surface-elevated rounded-lg overflow-hidden">
                      <summary className="px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer hover:text-[var(--text-primary)] flex items-center justify-between gap-2">
                        <span>{res.detail}</span>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] shrink-0">
                          Inspect response
                        </span>
                      </summary>
                      <pre className="px-3 pb-3 pt-1 text-xs font-mono-tabular text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap max-h-48">
                        {res.responseText}
                      </pre>
                    </details>
                  )}
                </div>
              );
            })
          ) : (
            <div className="px-5 py-10 text-center space-y-2.5">
              <p className="text-sm text-[var(--text-secondary)]">
                No webhook assertions match the current search or filters.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear filters
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Suite Run History */}
      {projectRuns.length > 0 && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent suite runs</h2>
            <div className="flex items-center gap-2.5 flex-wrap">
              <div
                className="inline-flex rounded-lg p-0.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
                role="group"
                aria-label="Filter suite runs by result"
              >
                {(
                  [
                    ['all', 'All'],
                    ['pass', 'Passed'],
                    ['fail', 'Failed'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={runStatusFilter === val}
                    onClick={() => setRunStatusFilter(val)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      runStatusFilter === val
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                value={runLatencyFilter}
                onChange={e => setRunLatencyFilter(e.target.value as WebhookTestLatencyFilter)}
                aria-label="Filter suite runs by latency range"
                data-testid="suite-runs-latency-filter"
                className="input-base rounded-lg px-2 py-1 text-[11px] font-mono-tabular shrink-0"
              >
                <option value="all">All latency</option>
                <option value="lt100">&lt;100ms</option>
                <option value="lt500">&lt;500ms</option>
                <option value="gte500">&ge;500ms</option>
              </select>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {!hasRunFilters
                  ? `${projectRuns.length} logged`
                  : `${filteredRuns.length} of ${projectRuns.length}`}
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            {filteredRuns.length > 0 ? (
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-elevated)] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">Timestamp</th>
                    <th className="px-4 py-2.5 font-semibold">Mode</th>
                    <th className="px-4 py-2.5 font-semibold">Result</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Avg latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {filteredRuns.slice(0, 8).map(run => (
                    <tr key={run.id} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                      <td className="px-5 py-2.5 text-[var(--text-muted)] whitespace-nowrap">
                        {fmtDateTime(run.ranAt)}
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-secondary)]">{run.mode}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className="font-semibold"
                          style={{ color: run.failed === 0 ? 'var(--success)' : 'var(--danger)' }}
                        >
                          {run.passed}/{run.total} passed
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular text-right text-[var(--text-primary)]">
                        {run.avgLatencyMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="px-5 py-6 text-center space-y-2">
                <div className="text-xs text-[var(--text-muted)]">
                  No suite runs match the selected filters.
                </div>
                {hasRunFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setRunStatusFilter('all');
                      setRunLatencyFilter('all');
                    }}
                    className="btn-secondary rounded-lg px-2.5 py-1 text-[11px] font-medium inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset filters
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Add Custom Test Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add custom webhook unit test"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button type="submit" form="bss-custom-test-form" className="btn-primary rounded-lg px-4 py-2 text-sm font-medium">
              Add test case
            </button>
          </>
        }
      >
        <form id="bss-custom-test-form" onSubmit={handleCreateCustom} className="space-y-3.5">
          <div>
            <label htmlFor="ut-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Test name *
            </label>
            <input
              id="ut-name"
              required
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="e.g. Order created webhook returns 200"
              className="input-base rounded-lg px-3 py-2 text-sm w-full"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="ut-method" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Method
              </label>
              <select
                id="ut-method"
                value={newMethod}
                onChange={e => setNewMethod(e.target.value as 'GET' | 'POST' | 'OPTIONS')}
                className="input-base rounded-lg px-3 py-2 text-sm w-full"
              >
                <option value="POST">POST</option>
                <option value="GET">GET</option>
                <option value="OPTIONS">OPTIONS</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ut-status" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Expected HTTP status code(s) *
              </label>
              <input
                id="ut-status"
                required
                value={newExpectedStatus}
                onChange={e => setNewExpectedStatus(e.target.value)}
                placeholder="200 or 200, 204"
                className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ut-url" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Endpoint URL *
            </label>
            <input
              id="ut-url"
              required
              value={newUrl}
              onChange={e => setNewUrl(e.target.value)}
              placeholder="https://api.bssgroupbd.com/minmax/webhook"
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>

          <div>
            <label htmlFor="ut-body-inc" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Expected response substring (optional)
            </label>
            <input
              id="ut-body-inc"
              value={newBodyIncludes}
              onChange={e => setNewBodyIncludes(e.target.value)}
              placeholder='e.g. "ok": true'
              className="input-base rounded-lg px-3 py-2 text-sm font-mono-tabular w-full"
            />
          </div>

          {newMethod === 'POST' && (
            <div>
              <label htmlFor="ut-body" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                JSON body
              </label>
              <textarea
                id="ut-body"
                rows={4}
                value={newBody}
                onChange={e => setNewBody(e.target.value)}
                className="input-base rounded-lg px-3 py-2 text-xs font-mono-tabular w-full"
              />
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
