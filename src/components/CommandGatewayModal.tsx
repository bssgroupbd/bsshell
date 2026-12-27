import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight, Bell, Eye, EyeOff, KeyRound, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import type { CommandGatewaySettings } from '../types';
import { DEFAULT_COMMAND_URL, deriveAiDiagnoseUrl, resolveCommandTargetUrl } from '../utils/orchestrator';
import { Modal } from './Modal';

interface CommandGatewayModalProps {
  open: boolean;
  settings: CommandGatewaySettings;
  onClose: () => void;
  onSave: (next: CommandGatewaySettings) => void;
  onOpenSecretsChecklist: () => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function CommandGatewayModal({
  open,
  settings,
  onClose,
  onSave,
  onOpenSecretsChecklist,
  onToast,
}: CommandGatewayModalProps) {
  const [gatewayUrl, setGatewayUrl] = useState(settings.gatewayUrl);
  const [fallbackUrl, setFallbackUrl] = useState(settings.fallbackUrl || '');
  const [useFallback, setUseFallback] = useState(Boolean(settings.useFallback));
  const [token, setToken] = useState(settings.token);
  const [simulateMode, setSimulateMode] = useState(settings.simulateMode);
  const [autoAlert, setAutoAlert] = useState(settings.autoAlert);
  const [persistToken, setPersistToken] = useState(settings.persistToken);
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    if (!open) return;
    setGatewayUrl(settings.gatewayUrl || DEFAULT_COMMAND_URL);
    setFallbackUrl(settings.fallbackUrl || '');
    setUseFallback(Boolean(settings.useFallback && settings.fallbackUrl?.trim()));
    setToken(settings.token || '');
    setSimulateMode(settings.simulateMode);
    setAutoAlert(settings.autoAlert);
    setPersistToken(settings.persistToken);
    setShowToken(false);
  }, [open, settings]);

  const validateHttps = (raw: string, label: string): boolean => {
    if (!/^https:\/\//i.test(raw)) {
      onToast(`${label} must start with https://`, 'error');
      return false;
    }
    try {
      new URL(raw);
      return true;
    } catch {
      onToast(`Enter a valid ${label}`, 'error');
      return false;
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedPrimary = gatewayUrl.trim() || DEFAULT_COMMAND_URL;
    const trimmedFallback = fallbackUrl.trim();
    if (!validateHttps(trimmedPrimary, 'Command Gateway URL')) return;
    if (trimmedFallback && !validateHttps(trimmedFallback, 'Fallback Worker URL')) return;

    const effectiveUseFallback = Boolean(useFallback && trimmedFallback);
    onSave({
      gatewayUrl: trimmedPrimary,
      fallbackUrl: trimmedFallback,
      useFallback: effectiveUseFallback,
      token: token.trim(),
      simulateMode,
      autoAlert,
      persistToken,
    });
    onToast(
      simulateMode
        ? 'Command Gateway saved (Simulate mode)'
        : effectiveUseFallback
          ? 'Command Gateway saved (Live via Fallback)'
          : 'Command Gateway saved (Live mode)',
      'success',
    );
    onClose();
  };

  const handleToggleFallback = () => {
    const trimmedFallback = fallbackUrl.trim();
    if (!trimmedFallback && !useFallback) {
      onToast('Enter a Fallback Worker URL first', 'warning');
      document.getElementById('cmd-gw-fallback-url')?.focus();
      return;
    }
    setUseFallback(prev => !prev);
  };

  const activeTargetUrl = resolveCommandTargetUrl({
    gatewayUrl: gatewayUrl.trim() || DEFAULT_COMMAND_URL,
    fallbackUrl: fallbackUrl.trim(),
    useFallback,
  });
  const derivedAiUrl = deriveAiDiagnoseUrl(activeTargetUrl);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Command Gateway settings"
      maxWidth="max-w-xl"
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
      <form id="bss-command-gateway-form" onSubmit={handleSubmit} className="space-y-4">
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
            Never store real production secrets on shared devices — keep live API tokens in Cloudflare Secrets.
          </div>
        </div>

        {/* Mode Toggle */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Execution mode</div>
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
          <p className="text-[11px] text-[var(--text-muted)]">
            {simulateMode
              ? 'Safe dry-run out of the box. Returns realistic responses without touching GitHub, Telegram, or Gemini.'
              : 'Sends real authenticated POST requests with Authorization: Bearer <COMMAND_TOKEN>.'}
          </p>
        </div>

        {/* Primary Command Gateway URL */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="cmd-gw-url" className="text-xs font-medium text-[var(--text-secondary)]">
              Command Gateway URL (primary)
            </label>
            {gatewayUrl !== DEFAULT_COMMAND_URL && (
              <button
                type="button"
                onClick={() => setGatewayUrl(DEFAULT_COMMAND_URL)}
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
            required
            value={gatewayUrl}
            onChange={e => setGatewayUrl(e.target.value)}
            placeholder={DEFAULT_COMMAND_URL}
            className="input-base rounded-lg px-3 py-2 text-xs sm:text-sm font-mono-tabular w-full"
          />
        </div>

        {/* Editable Fallback Worker URL + One-Click Switch */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label htmlFor="cmd-gw-fallback-url" className="text-xs font-medium text-[var(--text-secondary)]">
              Fallback Worker URL (optional)
            </label>
            <button
              type="button"
              onClick={handleToggleFallback}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                useFallback ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              <ArrowLeftRight className="w-3 h-3" />
              {useFallback ? 'Using Fallback (switch to primary)' : 'Use Fallback'}
            </button>
          </div>
          <input
            id="cmd-gw-fallback-url"
            type="url"
            value={fallbackUrl}
            onChange={e => {
              const val = e.target.value;
              setFallbackUrl(val);
              if (!val.trim() && useFallback) setUseFallback(false);
            }}
            placeholder="https://your-new-worker.workers.dev/command"
            className="input-base rounded-lg px-3 py-2 text-xs sm:text-sm font-mono-tabular w-full"
          />
          <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular break-all">
            Active: <span className="text-[var(--text-primary)]">{activeTargetUrl}</span> · AI:{' '}
            <span>{derivedAiUrl}</span>
          </div>
        </div>

        {/* Masked Bearer Token */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="cmd-gw-token"
              className="text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Command Bearer Token
            </label>
            {token && (
              <button
                type="button"
                onClick={() => setToken('')}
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
              value={token}
              onChange={e => setToken(e.target.value)}
              placeholder="Paste COMMAND_TOKEN (never hardcoded)"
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
          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={persistToken}
              onChange={e => setPersistToken(e.target.checked)}
              className="w-3.5 h-3.5 accent-[var(--accent)]"
            />
            <span>Remember token in localStorage (unchecked = current session only)</span>
          </label>
        </div>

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
