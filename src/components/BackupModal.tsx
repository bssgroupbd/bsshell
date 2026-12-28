import { useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import type { WorkspaceState } from '../types';
import { sanitizeBackup } from '../utils/bssLogic';
import { downloadTextFile } from '../utils/formatters';
import { Modal } from './Modal';

interface BackupModalProps {
  open: boolean;
  state: WorkspaceState;
  onClose: () => void;
  onRestore: (parsed: Partial<WorkspaceState>) => void;
  onToast: (message: string, type: 'success' | 'error' | 'warning' | 'info') => void;
}

export function BackupModal({ open, state, onClose, onRestore, onToast }: BackupModalProps) {
  const [stripSecrets, setStripSecrets] = useState(true);
  const [importText, setImportText] = useState('');

  const handleExport = () => {
    const cleaned = sanitizeBackup(state, stripSecrets);
    const suffix = stripSecrets ? 'sanitized' : 'full';
    const filename = `bssshell-backup-${suffix}.json`;
    downloadTextFile(filename, JSON.stringify(cleaned, null, 2), 'application/json');
    onToast(`Downloaded ${filename}`, 'success');
  };

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleImport = () => {
    const raw = importText.trim();
    if (!raw) {
      onToast('Paste or select a JSON backup first', 'warning');
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
      if (!Array.isArray(parsed.projects) || !parsed.projects.length) {
        onToast('Invalid backup: missing projects array', 'error');
        return;
      }
      onRestore(parsed);
      setImportText('');
      onClose();
      onToast('Workspace restored from backup', 'success');
    } catch {
      onToast('Invalid JSON format', 'error');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Export or import workspace backup">
      <div className="space-y-4">
        <div className="surface-elevated rounded-xl p-4 space-y-3">
          <div className="font-semibold text-sm text-[var(--text-primary)]">Export JSON backup</div>
          <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={stripSecrets}
              onChange={e => setStripSecrets(e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--accent)]"
            />
            <span>Strip local verify tokens, webhook secrets, and Cloudflare account tokens before export</span>
          </label>
          <button
            type="button"
            onClick={handleExport}
            className="btn-primary rounded-lg px-4 py-2 text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Download backup JSON
          </button>
        </div>

        <div className="surface-elevated rounded-xl p-4 space-y-3">
          <div className="font-semibold text-sm text-[var(--text-primary)]">Import JSON backup</div>
          <p className="text-xs text-[var(--text-muted)]">
            Upload a previously exported BSSShell JSON file or paste JSON below. Replaces the current workspace.
          </p>
          <input
            type="file"
            accept=".json,application/json"
            onChange={handleFile}
            className="text-xs text-[var(--text-secondary)] block w-full"
          />
          <textarea
            rows={4}
            value={importText}
            onChange={e => setImportText(e.target.value)}
            placeholder='{"projects": [...]}'
            className="input-base rounded-lg px-3 py-2 text-xs font-mono-tabular w-full"
          />
          <button
            type="button"
            onClick={handleImport}
            className="btn-secondary rounded-lg px-4 py-2 text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Restore workspace
          </button>
        </div>
      </div>
    </Modal>
  );
}
