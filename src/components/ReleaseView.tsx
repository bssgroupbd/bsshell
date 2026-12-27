import { useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { Project, ReleaseGateState } from '../types';
import { GATE_ITEMS } from '../data/seed';
import { fmtDateTime } from '../utils/formatters';

interface ReleaseViewProps {
  project: Project | null;
  gate: ReleaseGateState;
  onToggleCheck: (key: string, checked: boolean) => void;
  onUpdateNotes: (notes: string) => void;
  onAddDeploy: (entry: { tag: string; target: string; note: string }) => void;
  onToggleRollback: (id: string) => void;
  onDeleteDeploy: (id: string) => void;
}

export function ReleaseView({
  project,
  gate,
  onToggleCheck,
  onUpdateNotes,
  onAddDeploy,
  onToggleRollback,
  onDeleteDeploy,
}: ReleaseViewProps) {
  const [tag, setTag] = useState('');
  const [target, setTarget] = useState('Cloudflare Worker');
  const [note, setNote] = useState('');

  if (!project) {
    return (
      <div className="surface-card rounded-xl p-8 text-sm text-[var(--text-secondary)]">
        Select or create a project first.
      </div>
    );
  }

  const doneCount = GATE_ITEMS.filter(([k]) => Boolean(gate.checklist[k])).length;
  const ready = doneCount === GATE_ITEMS.length;
  const pct = Math.round((doneCount / GATE_ITEMS.length) * 100);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!tag.trim() || !note.trim()) return;
    onAddDeploy({ tag: tag.trim(), target, note: note.trim() });
    setTag('');
    setNote('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Release gate &amp; rollback — {project.name}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Pre-deploy QA gate, deploy log, and rollback playbook persisted per project.
          </p>
        </div>
        <span
          className="text-xs font-semibold tabular-nums whitespace-nowrap"
          style={{ color: ready ? 'var(--success)' : 'var(--warning)' }}
        >
          {ready ? 'Ready to deploy' : `Blocked (${doneCount}/${GATE_ITEMS.length} checks)`}
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section className="xl:col-span-5 surface-card rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Pre-deploy QA checklist</h2>
            <span className="text-xs font-mono-tabular text-[var(--text-muted)]">{pct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${pct}%`, background: ready ? 'var(--success)' : 'var(--warning)' }}
            />
          </div>
          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {GATE_ITEMS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-3 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(gate.checklist[key])}
                  onChange={e => onToggleCheck(key, e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)] shrink-0"
                />
                <span
                  className={`text-sm text-[var(--text-primary)] ${
                    gate.checklist[key] ? 'line-through opacity-65' : ''
                  }`}
                >
                  {label}
                </span>
              </label>
            ))}
          </div>
          <div className="pt-2 space-y-1.5">
            <label htmlFor="rollback-notes" className="text-xs font-semibold text-[var(--text-secondary)] block">
              Rollback playbook &amp; notes
            </label>
            <textarea
              id="rollback-notes"
              rows={4}
              value={gate.rollbackNotes || ''}
              onChange={e => onUpdateNotes(e.target.value)}
              placeholder="Record last known-good commit SHA, Vercel deployment ID, or Cloudflare Worker version..."
              className="input-base rounded-lg px-3 py-2.5 text-xs w-full"
            />
          </div>
        </section>

        <section className="xl:col-span-7 surface-card rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Deploy note log</h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              required
              aria-label="Deploy tag or commit SHA"
              value={tag}
              onChange={e => setTag(e.target.value)}
              placeholder="v2.1.0 / SHA"
              className="input-base rounded-lg px-3 py-2 text-xs font-mono-tabular sm:col-span-3"
            />
            <select
              aria-label="Deploy target"
              value={target}
              onChange={e => setTarget(e.target.value)}
              className="input-base rounded-lg px-3 py-2 text-xs sm:col-span-3"
            >
              <option>Cloudflare Worker</option>
              <option>Vercel</option>
              <option>GitHub Release</option>
            </select>
            <input
              required
              aria-label="Deploy summary note"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Short deploy summary..."
              className="input-base rounded-lg px-3 py-2 text-xs sm:col-span-4"
            />
            <button
              type="submit"
              className="btn-primary rounded-lg px-3 py-2 text-xs font-medium sm:col-span-2 whitespace-nowrap"
            >
              Log deploy
            </button>
          </form>

          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {gate.deploys.length ? (
              gate.deploys.map(dep => (
                <div key={dep.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs tabular-nums">
                      <span className="font-mono-tabular font-bold text-[var(--text-primary)]">{dep.tag}</span>
                      <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                      <span className="text-[var(--text-secondary)]">{dep.target}</span>
                      <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                      <span
                        className="font-medium"
                        style={{ color: dep.rolledBack ? 'var(--danger)' : 'var(--success)' }}
                      >
                        {dep.rolledBack ? 'Rolled back' : 'Active'}
                      </span>
                      <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                      <span className="text-[var(--text-muted)]">{fmtDateTime(dep.ts)}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{dep.note}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRollback(dep.id)}
                      className="btn-secondary rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap"
                    >
                      {dep.rolledBack ? 'Restore' : 'Rollback'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteDeploy(dep.id)}
                      className="btn-ghost p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)]"
                      aria-label={`Delete deploy ${dep.tag}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-xs text-[var(--text-muted)] py-6 text-center">
                No deploy notes logged yet for {project.name}.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
