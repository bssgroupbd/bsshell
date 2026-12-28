import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import type { CloudflareAccountProfile, CommandGatewaySettings, Project } from '../types';
import { uid } from '../utils/bssLogic';
import {
  DEFAULT_COMMAND_URL,
  deriveAiDiagnoseUrl,
  getUrlHost,
  resolveCommandTargetUrl,
  resolveProjectCloudflareAccount,
  validateCloudflareAccountDraft,
} from '../utils/orchestrator';
import { Modal } from './Modal';

interface CommandGatewayModalProps {
  open: boolean;
  settings: CommandGatewaySettings;
  accounts: CloudflareAccountProfile[];
  defaultAccountId: string;
  projects: Project[];
  initialAccountId?: string;
  onClose: () => void;
  onSave: (payload: {
    simulateMode: boolean;
    autoAlert: boolean;
    accounts: CloudflareAccountProfile[];
    defaultAccountId: string;
  }) => void;
  onOpenSecretsChecklist: () => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function CommandGatewayModal({
  open,
  settings,
  accounts,
  defaultAccountId,
  projects,
  initialAccountId,
  onClose,
  onSave,
  onOpenSecretsChecklist,
  onToast,
}: CommandGatewayModalProps) {
  const [draftAccounts, setDraftAccounts] = useState<CloudflareAccountProfile[]>(accounts);
  const [draftDefaultId, setDraftDefaultId] = useState(defaultAccountId);
  const [selectedId, setSelectedId] = useState(initialAccountId || defaultAccountId);
  const [simulateMode, setSimulateMode] = useState(settings.simulateMode);
  const [autoAlert, setAutoAlert] = useState(settings.autoAlert);
  const [showToken, setShowToken] = useState(false);
  const [showErrorToken, setShowErrorToken] = useState(false);

  useEffect(() => {
    if (!open) return;
    const cloned = accounts.map(a => ({ ...a, errorIngestToken: a.errorIngestToken || '' }));
    setDraftAccounts(cloned);
    const nextDefault = cloned.some(a => a.id === defaultAccountId) ? defaultAccountId : cloned[0]?.id || '';
    setDraftDefaultId(nextDefault);
    const nextSelected =
      initialAccountId && cloned.some(a => a.id === initialAccountId) ? initialAccountId : nextDefault;
    setSelectedId(nextSelected);
    setSimulateMode(settings.simulateMode);
    setAutoAlert(settings.autoAlert);
    setShowToken(false);
    setShowErrorToken(false);
  }, [open, accounts, defaultAccountId, initialAccountId, settings.simulateMode, settings.autoAlert]);

  const selectedAccount = draftAccounts.find(a => a.id === selectedId) || draftAccounts[0] || null;

  const updateSelected = (patch: Partial<CloudflareAccountProfile>) => {
    if (!selectedAccount) return;
    setDraftAccounts(prev =>
      prev.map(acc => (acc.id === selectedAccount.id ? { ...acc, ...patch } : acc)),
    );
  };

  const handleAddAccount = () => {
    const newId = uid('cf');
    const nextIndex = draftAccounts.length + 1;
    const newProfile: CloudflareAccountProfile = {
      id: newId,
      label: `Cloudflare Account ${nextIndex}`,
      accountHint: '',
      gatewayUrl: '',
      fallbackUrl: '',
      useFallback: false,
      token: '',
      errorIngestToken: '',
      persistToken: false,
    };
    setDraftAccounts(prev => [...prev, newProfile]);
    setSelectedId(newId);
    setShowToken(false);
    setShowErrorToken(false);
  };

  const handleDeleteSelected = () => {
    if (!selectedAccount) return;
    if (draftAccounts.length <= 1) {
      onToast('Keep at least one Cloudflare account profile', 'warning');
      return;
    }
    const remaining = draftAccounts.filter(a => a.id !== selectedAccount.id);
    const nextDefault = draftDefaultId === selectedAccount.id ? remaining[0].id : draftDefaultId;
    setDraftAccounts(remaining);
    setDraftDefaultId(nextDefault);
    setSelectedId(nextDefault);
    setShowToken(false);
    setShowErrorToken(false);
    onToast(`Removed "${selectedAccount.label}" — save to apply`, 'info');
  };

  const handleToggleFallback = () => {
    if (!selectedAccount) return;
    const trimmedFallback = selectedAccount.fallbackUrl.trim();
    if (!trimmedFallback && !selectedAccount.useFallback) {
      onToast('Enter a Fallback Worker URL first', 'warning');
      document.getElementById('cmd-gw-fallback-url')?.focus();
      return;
    }
    updateSelected({ useFallback: !selectedAccount.useFallback });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    for (const acc of draftAccounts) {
      const error = validateCloudflareAccountDraft(
        { label: acc.label, gatewayUrl: acc.gatewayUrl, fallbackUrl: acc.fallbackUrl },
        acc.id,
        draftAccounts,
      );
      if (error) {
        setSelectedId(acc.id);
        onToast(`${acc.label || 'Account'}: ${error}`, 'error');
        return;
      }
    }

    const cleanedAccounts = draftAccounts.map(acc => {
      const trimmedPrimary = acc.gatewayUrl.trim();
      const trimmedFallback = acc.fallbackUrl.trim();
      return {
        ...acc,
        label: acc.label.trim(),
        accountHint: (acc.accountHint || '').trim(),
        gatewayUrl: trimmedPrimary,
        fallbackUrl: trimmedFallback,
        useFallback: Boolean(acc.useFallback && trimmedFallback),
        token: acc.token.trim(),
        errorIngestToken: (acc.errorIngestToken || '').trim(),
      };
    });

    const effectiveDefaultId = cleanedAccounts.some(a => a.id === draftDefaultId)
      ? draftDefaultId
      : cleanedAccounts[0].id;

    onSave({
      simulateMode,
      autoAlert,
      accounts: cleanedAccounts,
      defaultAccountId: effectiveDefaultId,
    });
    onToast(
      `Saved ${cleanedAccounts.length} Cloudflare account${cleanedAccounts.length === 1 ? '' : 's'} (${simulateMode ? 'Simulate' : 'Live'})`,
      'success',
    );
    onClose();
  };

  const activeTargetUrl = selectedAccount
    ? resolveCommandTargetUrl({
        gatewayUrl: selectedAccount.gatewayUrl.trim() || DEFAULT_COMMAND_URL,
        fallbackUrl: selectedAccount.fallbackUrl.trim(),
        useFallback: selectedAccount.useFallback,
      })
    : DEFAULT_COMMAND_URL;
  const derivedAiUrl = deriveAiDiagnoseUrl(activeTargetUrl);

  const countProjectsForAccount = (accountId: string) =>
    projects.filter(p => resolveProjectCloudflareAccount(p, accounts, defaultAccountId)?.id === accountId).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cloudflare accounts & Command Gateway"
      maxWidth="max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSecretsChecklist();
            }}
            className="btn-ghost rounded-lg px-3 py-2 text-xs font-medium mr-auto"
          >
            Cloudflare Secrets checklist
          </button>
          <button type="button" onClick={onClose} className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium">
            Cancel
          </button>
          <button
            type="submit"
            form="bss-command-gateway-form"
            className="btn-primary rounded-lg px-4 py-2 text-sm font-medium"
          >
            Save settings
          </button>
        </>
      }
    >
      <form id="bss-command-gateway-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        <div
          className="rounded-lg border p-3 text-xs leading-relaxed flex items-start gap-2.5"
          style={{
            background: 'var(--warning-soft)',
            borderColor: 'color-mix(in srgb, var(--warning) 35%, transparent)',
            color: 'var(--text-primary)',
          }}
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--warning)' }} />
          <div>
            <span className="font-semibold" style={{ color: 'var(--warning)' }}>
              Security notice:{' '}
            </span>
            Never store real production secrets on shared devices — keep live API tokens in each account&apos;s
            Cloudflare Secrets.
          </div>
        </div>

        {/* Global Mode Toggle */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Execution mode (all accounts)</div>
          <div
            className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            role="group"
            aria-label="Command Gateway execution mode"
          >
            <button
              type="button"
              onClick={() => setSimulateMode(true)}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                simulateMode
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-text)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Simulate Mode (safe dry-run)
            </button>
            <button
              type="button"
              onClick={() => setSimulateMode(false)}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                !simulateMode
                  ? 'bg-[var(--bg-surface)] text-[var(--success)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Live Mode (real POST)
            </button>
          </div>
        </div>

        {/* Linked Cloudflare Accounts List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-[var(--accent)]" />
              Linked Cloudflare accounts ({draftAccounts.length})
            </div>
            <button
              type="button"
              onClick={handleAddAccount}
              className="btn-secondary rounded-lg px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add account
            </button>
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-2"
            role="group"
            aria-label="Select Cloudflare account profile to edit"
          >
            {draftAccounts.map(acc => {
              const isSelected = selectedAccount?.id === acc.id;
              const isDefault = draftDefaultId === acc.id;
              const projCount = countProjectsForAccount(acc.id);
              const host = getUrlHost(acc.useFallback && acc.fallbackUrl ? acc.fallbackUrl : acc.gatewayUrl);
              return (
                <button
                  key={acc.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedId(acc.id);
                    setShowToken(false);
                    setShowErrorToken(false);
                  }}
                  className={`text-left rounded-lg border p-2.5 transition-colors min-w-0 ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50'
                      : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {acc.label || 'Untitled account'}
                    </span>
                    {isDefault && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--accent-text)] shrink-0">
                        Default
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate mt-0.5">
                    {host || 'Enter Worker URL'}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] mt-1">
                    <span className="text-[var(--text-secondary)] tabular-nums">
                      {projCount} project{projCount === 1 ? '' : 's'}
                    </span>
                    {(() => {
                      const hasCmd = Boolean(acc.token.trim());
                      const hasErr = Boolean((acc.errorIngestToken || '').trim());
                      const label =
                        hasCmd && hasErr
                          ? 'Both tokens set'
                          : hasCmd
                            ? 'Token set'
                            : hasErr
                              ? 'Error token set'
                              : 'No token';
                      return (
                        <span
                          className="font-medium whitespace-nowrap"
                          style={{ color: hasCmd || hasErr ? 'var(--success)' : 'var(--text-muted)' }}
                        >
                          {label}
                        </span>
                      );
                    })()}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Account Editor */}
        {selectedAccount && (
          <div className="surface-elevated rounded-xl p-4 space-y-3.5 border border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                Profile settings — {selectedAccount.label || 'New account'}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {draftDefaultId !== selectedAccount.id && (
                  <button
                    type="button"
                    onClick={() => setDraftDefaultId(selectedAccount.id)}
                    className="btn-ghost rounded-md px-2 py-1 text-[11px] font-medium inline-flex items-center gap-1 text-[var(--accent-text)]"
                  >
                    <Star className="w-3 h-3" />
                    Set default
                  </button>
                )}
                {draftAccounts.length > 1 && (
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="btn-ghost rounded-md px-2 py-1 text-[11px] font-medium inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--danger)]"
                    aria-label={`Remove ${selectedAccount.label || 'account'}`}
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="cf-acc-label" className="text-xs font-medium text-[var(--text-secondary)]">
                  Account label *
                </label>
                <input
                  id="cf-acc-label"
                  type="text"
                  value={selectedAccount.label}
                  onChange={e => updateSelected({ label: e.target.value })}
                  placeholder="e.g. Client Worker B"
                  className="input-base rounded-lg px-3 py-2 text-xs sm:text-sm w-full"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="cf-acc-hint" className="text-xs font-medium text-[var(--text-secondary)]">
                  Account note / email (optional)
                </label>
                <input
                  id="cf-acc-hint"
                  type="text"
                  value={selectedAccount.accountHint || ''}
                  onChange={e => updateSelected({ accountHint: e.target.value })}
                  placeholder="e.g. ops@client.com"
                  className="input-base rounded-lg px-3 py-2 text-xs sm:text-sm w-full"
                />
              </div>
            </div>

            {/* Primary Command Gateway URL */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="cmd-gw-url" className="text-xs font-medium text-[var(--text-secondary)]">
                  Command Gateway URL (primary) *
                </label>
                {selectedAccount.id === draftDefaultId && selectedAccount.gatewayUrl !== DEFAULT_COMMAND_URL && (
                  <button
                    type="button"
                    onClick={() => updateSelected({ gatewayUrl: DEFAULT_COMMAND_URL })}
                    className="text-[11px] font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset default
                  </button>
                )}
              </div>
              <input
                id="cmd-gw-url"
                type="url"
                value={selectedAccount.gatewayUrl}
                onChange={e => updateSelected({ gatewayUrl: e.target.value })}
                placeholder="https://your-account-worker.workers.dev/command"
                className="input-base rounded-lg px-3 py-2 text-xs sm:text-sm font-mono-tabular w-full"
              />
            </div>

            {/* Editable Fallback Worker URL + One-Click Switch */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label htmlFor="cmd-gw-fallback-url" className="text-xs font-medium text-[var(--text-secondary)]">
                  Fallback Worker URL (optional)
                </label>
                <button
                  type="button"
                  onClick={handleToggleFallback}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                    selectedAccount.useFallback ? 'btn-primary' : 'btn-secondary'
                  }`}
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  {selectedAccount.useFallback ? 'Using Fallback (switch to primary)' : 'Use Fallback'}
                </button>
              </div>
              <input
                id="cmd-gw-fallback-url"
                type="url"
                value={selectedAccount.fallbackUrl}
                onChange={e => {
                  const val = e.target.value;
                  updateSelected({
                    fallbackUrl: val,
                    useFallback: !val.trim() ? false : selectedAccount.useFallback,
                  });
                }}
                placeholder="https://your-backup-worker.workers.dev/command"
                className="input-base rounded-lg px-3 py-2 text-xs sm:text-sm font-mono-tabular w-full"
              />
              <div className="space-y-0.5 text-[11px] text-[var(--text-muted)] font-mono-tabular pt-0.5">
                <div className="truncate">
                  Active: <span className="text-[var(--text-primary)]">{activeTargetUrl}</span>
                </div>
                <div className="truncate">
                  AI diagnose: <span>{derivedAiUrl}</span>
                </div>
              </div>
            </div>

            {/* Masked Bearer Token */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="cmd-gw-token"
                  className="text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Command Bearer Token
                </label>
                {selectedAccount.token && (
                  <button
                    type="button"
                    onClick={() => updateSelected({ token: '' })}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)] inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="cmd-gw-token"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={selectedAccount.token}
                  onChange={e => updateSelected({ token: e.target.value })}
                  placeholder="Paste this account's COMMAND_TOKEN"
                  className="input-base rounded-lg pl-3 pr-10 py-2 text-xs sm:text-sm font-mono-tabular w-full"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(v => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label={showToken ? 'Hide command bearer token' : 'Show command bearer token'}
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Dedicated Error Ingest Token */}
              <div className="space-y-1 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="cmd-gw-error-token"
                    className="text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Error Ingest Token (optional — POST /errors)
                  </label>
                  {selectedAccount.errorIngestToken && (
                    <button
                      type="button"
                      onClick={() => updateSelected({ errorIngestToken: '' })}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)] inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="cmd-gw-error-token"
                    data-testid="cmd-gw-error-token"
                    type={showErrorToken ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={selectedAccount.errorIngestToken || ''}
                    onChange={e => updateSelected({ errorIngestToken: e.target.value })}
                    placeholder="Paste dedicated ERROR_INGEST_TOKEN"
                    className="input-base rounded-lg pl-3 pr-10 py-2 text-xs sm:text-sm font-mono-tabular w-full"
                  />
                  <button
                    type="button"
                    onClick={() => setShowErrorToken(v => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    aria-label={showErrorToken ? 'Hide error ingest token' : 'Show error ingest token'}
                  >
                    {showErrorToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Keep this separate from COMMAND_TOKEN so mobile/frontend apps reporting to{' '}
                  <span className="font-mono-tabular text-[var(--text-secondary)]">POST /errors</span> never gain
                  command access. Never commit tokens to git or <span className="font-mono-tabular">VITE_*</span>.
                </p>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={selectedAccount.persistToken}
                  onChange={e => updateSelected({ persistToken: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--accent)]"
                />
                <span>Remember this account&apos;s tokens in localStorage (unchecked = session only)</span>
              </label>
            </div>
          </div>
        )}

        {/* Auto-Alert Toggle */}
        <label className="surface-elevated rounded-lg p-3 flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={autoAlert}
            onChange={e => setAutoAlert(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-[var(--accent)] shrink-0"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
              Auto-Alert on failure or workflow completion
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
              Automatically triggers Telegram (and WhatsApp Cloud API if configured) whenever a command fails or a
              workflow dispatches.
            </p>
          </div>
        </label>
      </form>
    </Modal>
  );
}
