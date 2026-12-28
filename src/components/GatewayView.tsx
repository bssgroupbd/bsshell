import { useState } from 'react';
import { Copy, Download, ShieldCheck } from 'lucide-react';
import type { CloudflareAccountProfile, Project } from '../types';
import { generateCloudflareWorkerCode, generateVercelWebhookCode } from '../utils/bssLogic';
import { copyToClipboard, downloadTextFile } from '../utils/formatters';
import {
  buildCloudflareAgentSetupPrompt,
  buildWorkerProjectsForAccount,
  CLOUDFLARE_SECRETS_CHECKLIST,
  getUrlHost,
} from '../utils/orchestrator';

interface GatewayViewProps {
  projects: Project[];
  activeProject: Project | null;
  cloudflareAccounts: CloudflareAccountProfile[];
  defaultCloudflareAccountId: string;
  activeTab: 'worker' | 'vercel' | 'env' | 'secrets';
  envChecked: Record<string, boolean>;
  onChangeTab: (tab: 'worker' | 'vercel' | 'env' | 'secrets') => void;
  onToggleEnv: (name: string, checked: boolean) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function GatewayView({
  projects,
  activeProject,
  cloudflareAccounts,
  defaultCloudflareAccountId,
  activeTab,
  envChecked,
  onChangeTab,
  onToggleEnv,
  onToast,
}: GatewayViewProps) {
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const effectiveFilter =
    accountFilter !== 'all' && cloudflareAccounts.some(a => a.id === accountFilter) ? accountFilter : 'all';
  const active = buildWorkerProjectsForAccount(
    projects,
    effectiveFilter,
    cloudflareAccounts,
    defaultCloudflareAccountId,
  );
  const selectedAccount =
    effectiveFilter !== 'all' ? cloudflareAccounts.find(a => a.id === effectiveFilter) || null : null;
  const envRows = active.flatMap(p => {
    const key = p.slug.toUpperCase().replace(/[^A-Z0-9]/g, '_');
    return [
      { project: p.name, slug: p.slug, name: `${key}_VERIFY_TOKEN`, purpose: 'GET hub.verify_token challenge validation' },
      { project: p.name, slug: p.slug, name: `${key}_WEBHOOK_SECRET`, purpose: 'POST x-webhook-secret header verification' },
      { project: p.name, slug: p.slug, name: `${key}_TARGET_URL`, purpose: 'Upstream ERP / backend forwarding URL' },
    ];
  });

  const selectedHost = selectedAccount?.gatewayUrl
    ? getUrlHost(selectedAccount.useFallback && selectedAccount.fallbackUrl ? selectedAccount.fallbackUrl : selectedAccount.gatewayUrl)
    : 'api.bssgroupbd.com';
  const workerCode = generateCloudflareWorkerCode(active, selectedHost);
  const agentSetupPrompt = buildCloudflareAgentSetupPrompt({
    domainHost: selectedHost,
    projectSlugs: active.map(p => p.slug),
  });
  const vercelCode = generateVercelWebhookCode(activeProject);
  const envExample = envRows.map(r => `${r.name}=`).join('\n');
  const secretsText = CLOUDFLARE_SECRETS_CHECKLIST.map(
    s => `${s.name}= # ${s.required ? 'REQUIRED' : 'OPTIONAL'} — ${s.description}`,
  ).join('\n');

  const handleCopy = async () => {
    const text =
      activeTab === 'worker'
        ? workerCode
        : activeTab === 'vercel'
          ? vercelCode
          : activeTab === 'secrets'
            ? secretsText
            : envExample;
    const ok = await copyToClipboard(text);
    onToast(ok ? 'Copied to clipboard' : 'Copy failed', ok ? 'success' : 'error');
  };

  const handleDownload = () => {
    if (activeTab === 'worker') downloadTextFile('worker.js', workerCode, 'text/javascript');
    else if (activeTab === 'vercel') downloadTextFile('api-webhook.js', vercelCode, 'text/javascript');
    else if (activeTab === 'secrets') downloadTextFile('cloudflare-secrets.env.example', secretsText, 'text/plain');
    else downloadTextFile('.env.example', envExample, 'text/plain');
    onToast('Template downloaded', 'success');
  };

  const requiredCount = CLOUDFLARE_SECRETS_CHECKLIST.filter(s => s.required).length;
  const checkedRequired = CLOUDFLARE_SECRETS_CHECKLIST.filter(s => s.required && envChecked[s.name]).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Gateway route generator
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5 tabular-nums">
            Full Command Orchestrator for {active.length} active project{active.length === 1 ? '' : 's'} on{' '}
            <code className="font-mono-tabular text-[13px] text-[var(--text-primary)]">{selectedHost}</code>
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="btn-secondary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Copy className="w-4 h-4" />
            Copy
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="btn-primary rounded-lg px-3 py-2 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Download
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-lg p-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex-wrap gap-1"
          role="tablist"
          aria-label="Gateway output templates"
        >
          {(
            [
              ['worker', 'Cloudflare worker.js'],
              ['secrets', 'Cloudflare Secrets'],
              ['vercel', 'Vercel api/webhook.js'],
              ['env', 'Project env vars'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => onChangeTab(id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(activeTab === 'worker' || activeTab === 'env') && cloudflareAccounts.length > 0 && (
          <select
            aria-label="Scope generator to Cloudflare account"
            data-testid="gateway-account-filter"
            value={effectiveFilter}
            onChange={e => setAccountFilter(e.target.value)}
            className="input-base rounded-lg px-3 py-1.5 text-xs font-medium"
          >
            <option value="all">All active projects ({projects.filter(p => !p.archived).length})</option>
            {cloudflareAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>
                {acc.label}
                {acc.gatewayUrl ? ` (${getUrlHost(acc.gatewayUrl)})` : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {activeTab === 'worker' && (
        <div className="terminal-shell rounded-xl overflow-hidden">
          <div className="terminal-header px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-300 font-mono-tabular flex-wrap">
            <span>
              worker.js — {selectedAccount ? `${selectedAccount.label} (${active.length} route${active.length === 1 ? '' : 's'})` : 'Orchestrator + Webhook router'}
            </span>
            <span className="text-emerald-400">GitHub · Telegram/WhatsApp · AI · Auth · CORS</span>
          </div>
          <pre className="p-4 text-xs leading-relaxed overflow-x-auto max-h-[580px]">{workerCode}</pre>
        </div>
      )}

      {activeTab === 'secrets' && (
        <div className="space-y-4">
          <div
            className="rounded-xl border p-4 text-xs leading-relaxed flex items-start gap-3"
            style={{
              background: 'var(--info-soft)',
              borderColor: 'color-mix(in srgb, var(--info) 35%, transparent)',
              color: 'var(--text-primary)',
            }}
          >
            <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--info)' }} />
            <div className="space-y-1">
              <div className="font-semibold text-sm">Least-privilege token recommendation</div>
              <p className="text-[var(--text-secondary)]">
                For <code className="font-mono-tabular text-[var(--text-primary)]">GITHUB_TOKEN</code>, create a{' '}
                <strong className="text-[var(--text-primary)]">fine-grained GitHub personal access token</strong>{' '}
                restricted strictly to your target repositories with only{' '}
                <code className="font-mono-tabular text-[var(--text-primary)]">issues: write</code> and{' '}
                <code className="font-mono-tabular text-[var(--text-primary)]">actions: write</code>. Never use broad
                classic <code className="font-mono-tabular text-[var(--text-primary)]">admin:*</code> tokens.
              </p>
              <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] pt-0.5">
                Required secrets checked: {checkedRequired}/{requiredCount} · Add via{' '}
                <code className="text-[var(--text-primary)]">wrangler secret put &lt;NAME&gt;</code>
              </div>
            </div>
          </div>

          <div className="surface-card rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-elevated)] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Set</th>
                    <th className="px-4 py-3 font-semibold">Secret</th>
                    <th className="px-4 py-3 font-semibold">Requirement</th>
                    <th className="px-4 py-3 font-semibold">Purpose &amp; scope guidance</th>
                    <th className="px-4 py-3 font-semibold text-right">Copy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {CLOUDFLARE_SECRETS_CHECKLIST.map(s => (
                    <tr key={s.name} className="hover:bg-[var(--bg-elevated)]/60">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={Boolean(envChecked[s.name])}
                          onChange={e => onToggleEnv(s.name, e.target.checked)}
                          aria-label={`Mark ${s.name} configured`}
                          className="w-4 h-4 accent-[var(--accent)]"
                        />
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                          {s.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{s.group}</div>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <span
                          className="text-[11px] font-semibold"
                          style={{ color: s.required ? 'var(--warning)' : 'var(--text-muted)' }}
                        >
                          {s.required ? 'Required' : 'Optional'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)] leading-relaxed min-w-[260px]">
                        <div>{s.description}</div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-1">{s.scopeNote}</div>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyToClipboard(`npx wrangler secret put ${s.name}`);
                            onToast(ok ? `Copied wrangler command for ${s.name}` : 'Copy failed', ok ? 'success' : 'error');
                          }}
                          className="btn-ghost p-1.5 rounded"
                          title={`Copy wrangler secret put ${s.name}`}
                          aria-label={`Copy wrangler command for ${s.name}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="surface-card rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Cloudflare Agent full setup prompt
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Copy and paste into Cloudflare Agent to configure Zero Trust Access, KV live logs, secrets, and WAF rate limiting for <code className="font-mono-tabular text-[var(--text-primary)]">{selectedHost}</code>.
                </p>
              </div>
              <button
                type="button"
                data-testid="copy-cf-agent-prompt"
                onClick={async () => {
                  const ok = await copyToClipboard(agentSetupPrompt);
                  onToast(ok ? 'Cloudflare Agent prompt copied' : 'Copy failed', ok ? 'success' : 'error');
                }}
                className="btn-primary rounded-lg px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy setup prompt
              </button>
            </div>
            <pre className="terminal-shell rounded-lg p-3.5 text-[11px] leading-relaxed overflow-x-auto max-h-64 whitespace-pre-wrap break-words font-mono-tabular">
              {agentSetupPrompt}
            </pre>
          </div>
        </div>
      )}

      {activeTab === 'vercel' && (
        <div className="terminal-shell rounded-xl overflow-hidden">
          <div className="terminal-header px-4 py-2.5 flex items-center justify-between text-xs text-slate-300 font-mono-tabular">
            <span>api/webhook.js — {activeProject?.name || 'Active project'}</span>
            <span className="text-sky-400">Serverless handler</span>
          </div>
          <pre className="p-4 text-xs leading-relaxed overflow-x-auto max-h-[580px]">{vercelCode}</pre>
        </div>
      )}

      {activeTab === 'env' && (
        <div className="surface-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-elevated)] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Set</th>
                  <th className="px-4 py-3 font-semibold">Project</th>
                  <th className="px-4 py-3 font-semibold">Variable name</th>
                  <th className="px-4 py-3 font-semibold">Purpose</th>
                  <th className="px-4 py-3 font-semibold text-right">Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {envRows.map(r => (
                  <tr key={r.name} className="hover:bg-[var(--bg-elevated)]/60">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={Boolean(envChecked[r.name])}
                        onChange={e => onToggleEnv(r.name, e.target.checked)}
                        aria-label={`Mark ${r.name} configured`}
                        className="w-4 h-4 accent-[var(--accent)]"
                      />
                    </td>
                    <td className="px-4 py-3 text-[var(--text-primary)] font-medium whitespace-nowrap">
                      {r.project}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap">
                      {r.name}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">{r.purpose}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(r.name);
                          onToast(ok ? 'Variable name copied' : 'Copy failed', ok ? 'success' : 'error');
                        }}
                        className="btn-ghost p-1.5 rounded"
                        aria-label={`Copy ${r.name}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
