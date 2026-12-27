import { ArrowLeftRight, Copy } from 'lucide-react';
import type { DesignPromptState } from '../types';
import { UI_CHECKLIST_ITEMS } from '../data/seed';
import { contrastRatio, evaluateWcag, hexToRgb } from '../utils/bssLogic';
import { copyToClipboard } from '../utils/formatters';

interface UiUxViewProps {
  checklist: Record<string, boolean>;
  contrast: { fg: string; bg: string };
  designPrompt: DesignPromptState;
  onToggleCheck: (key: string, value: boolean) => void;
  onUpdateContrast: (fg: string, bg: string) => void;
  onUpdateDesignPrompt: (patch: Partial<DesignPromptState>) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function UiUxView({
  checklist,
  contrast,
  designPrompt,
  onToggleCheck,
  onUpdateContrast,
  onUpdateDesignPrompt,
  onToast,
}: UiUxViewProps) {
  const doneCount = UI_CHECKLIST_ITEMS.filter(([k]) => Boolean(checklist[k])).length;
  const pct = Math.round((doneCount / UI_CHECKLIST_ITEMS.length) * 100);

  const ratio = contrastRatio(contrast.fg, contrast.bg);
  const wcag = evaluateWcag(ratio);

  const generatedPrompt = `Design a production-grade ${designPrompt.section} using ${designPrompt.stack} in a "${designPrompt.aesthetic}" style.
Requirements:
- ${designPrompt.dualTheme ? 'Full dual-theme support (Light mode + Dark mode) using semantic CSS variables.' : 'Single high-contrast theme with accessible color tokens.'}
- ${designPrompt.mobileFirst ? 'Mobile-first responsive layout from 360px to 1440px+ with zero horizontal scroll and ≥44px touch targets.' : 'Desktop-first responsive layout.'}
- WCAG AA contrast ratio (≥4.5:1 body text), keyboard focus-visible rings, and descriptive aria-labels on icon buttons.
- Realistic empty, loading, and error states.${designPrompt.notes ? `\n- Extra notes: ${designPrompt.notes}` : ''}`;

  const handleCopy = async () => {
    const ok = await copyToClipboard(generatedPrompt);
    onToast(ok ? 'Design prompt copied' : 'Copy failed', ok ? 'success' : 'error');
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          UI/UX &amp; design advisor
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Interactive quality audit, live WCAG contrast checker, and section design prompt builder.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section className="xl:col-span-6 surface-card rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">UI/UX audit checklist</h2>
            <span
              className="text-xs font-semibold tabular-nums"
              style={{ color: pct === 100 ? 'var(--success)' : 'var(--accent-text)' }}
            >
              {doneCount}/{UI_CHECKLIST_ITEMS.length} ({pct}%)
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${pct}%`,
                background: pct === 100 ? 'var(--success)' : 'var(--accent)',
              }}
            />
          </div>
          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {UI_CHECKLIST_ITEMS.map(([key, title, desc]) => (
              <label key={key} className="flex items-start gap-3 py-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(checklist[key])}
                  onChange={e => onToggleCheck(key, e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[var(--accent)] shrink-0"
                />
                <div className="min-w-0">
                  <div
                    className={`text-sm font-medium text-[var(--text-primary)] ${
                      checklist[key] ? 'line-through opacity-65' : ''
                    }`}
                  >
                    {title}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5">{desc}</div>
                </div>
              </label>
            ))}
          </div>
        </section>

        <div className="xl:col-span-6 space-y-4">
          <section className="surface-card rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">WCAG contrast calculator</h2>
              <button
                type="button"
                onClick={() => onUpdateContrast(contrast.bg, contrast.fg)}
                className="btn-secondary rounded-lg px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Swap
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-2.5 surface-elevated rounded-lg p-2.5">
                <input
                  type="color"
                  aria-label="Foreground color picker"
                  value={hexToRgb(contrast.fg) ? contrast.fg : '#F1F5F9'}
                  onChange={e => onUpdateContrast(e.target.value, contrast.bg)}
                  className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <label htmlFor="fg-hex" className="block text-[11px] font-medium text-[var(--text-muted)]">
                    Foreground text
                  </label>
                  <input
                    id="fg-hex"
                    type="text"
                    value={contrast.fg}
                    onChange={e => onUpdateContrast(e.target.value, contrast.bg)}
                    className="input-base rounded px-2 py-1 text-xs font-mono-tabular w-full mt-0.5"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 surface-elevated rounded-lg p-2.5">
                <input
                  type="color"
                  aria-label="Background color picker"
                  value={hexToRgb(contrast.bg) ? contrast.bg : '#0B1224'}
                  onChange={e => onUpdateContrast(contrast.fg, e.target.value)}
                  className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <label htmlFor="bg-hex" className="block text-[11px] font-medium text-[var(--text-muted)]">
                    Background
                  </label>
                  <input
                    id="bg-hex"
                    type="text"
                    value={contrast.bg}
                    onChange={e => onUpdateContrast(contrast.fg, e.target.value)}
                    className="input-base rounded px-2 py-1 text-xs font-mono-tabular w-full mt-0.5"
                  />
                </div>
              </div>
            </div>

            <div
              className="rounded-lg p-4 border border-[var(--border-subtle)] space-y-1.5"
              style={{ background: contrast.bg, color: contrast.fg }}
            >
              <div className="text-lg font-bold tabular-nums">Live contrast preview ({ratio.toFixed(2)}:1)</div>
              <p className="text-sm m-0 opacity-95">
                Body text, labels, and code blocks remain crisp and legible across desktop and mobile viewports.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
              {[
                ['AA normal', wcag.aaNormal, '4.5:1'],
                ['AA large', wcag.aaLarge, '3:1'],
                ['AAA normal', wcag.aaaNormal, '7:1'],
                ['AAA large', wcag.aaaLarge, '4.5:1'],
              ].map(([label, pass, req]) => (
                <div key={String(label)} className="surface-elevated rounded-lg px-2.5 py-2">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {label} ({req})
                  </div>
                  <div
                    className="font-semibold mt-0.5"
                    style={{ color: pass ? 'var(--success)' : 'var(--danger)' }}
                  >
                    {pass ? 'Pass' : 'Fail'}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-card rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Section design prompt</h2>
              <button
                type="button"
                onClick={handleCopy}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                aria-label="Design prompt section"
                value={designPrompt.section}
                onChange={e => onUpdateDesignPrompt({ section: e.target.value })}
                className="input-base rounded-lg px-3 py-2 text-xs"
              >
                {[
                  'Dashboard KPI Grid',
                  'Hero Section',
                  'Data Table',
                  'Modal Form',
                  'Sidebar Navigation',
                  'Pricing Tier Grid',
                  'Webhook Inspector Panel',
                ].map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Design prompt stack"
                value={designPrompt.stack}
                onChange={e => onUpdateDesignPrompt({ stack: e.target.value })}
                className="input-base rounded-lg px-3 py-2 text-xs"
              >
                {['React + Tailwind', 'Next.js + Tailwind', 'HTML + CSS Variables', 'Flutter Material 3'].map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <input
              aria-label="Optional design notes"
              value={designPrompt.notes}
              onChange={e => onUpdateDesignPrompt({ notes: e.target.value })}
              placeholder="Optional brand or layout notes..."
              className="input-base rounded-lg px-3 py-2 text-xs w-full"
            />
            <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={designPrompt.dualTheme}
                  onChange={e => onUpdateDesignPrompt({ dualTheme: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Dual theme
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={designPrompt.mobileFirst}
                  onChange={e => onUpdateDesignPrompt({ mobileFirst: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Mobile 360px+
              </label>
            </div>
            <pre className="terminal-shell rounded-lg p-3 text-xs whitespace-pre-wrap leading-relaxed max-h-48 overflow-auto">
              {generatedPrompt}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
