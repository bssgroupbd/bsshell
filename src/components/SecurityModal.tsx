import { ShieldAlert } from 'lucide-react';
import { Modal } from './Modal';

interface SecurityModalProps {
  open: boolean;
  onClose: () => void;
}

export function SecurityModal({ open, onClose }: SecurityModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Security and secret hygiene"
      footer={
        <button type="button" onClick={onClose} className="btn-primary rounded-lg px-4 py-2 text-sm font-medium">
          Understood
        </button>
      }
    >
      <div
        className="rounded-xl p-4 text-sm space-y-2 border"
        style={{
          background: 'var(--warning-soft)',
          borderColor: 'color-mix(in srgb, var(--warning) 35%, transparent)',
        }}
      >
        <div className="font-semibold flex items-center gap-2 text-[var(--warning)]">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          Avoid storing live production secrets on shared browsers
        </div>
        <p className="text-[var(--text-secondary)]">
          Keep production keys inside Cloudflare Workers or Vercel Environment Variables. Any test values entered in
          BSSShell stay inside your browser&apos;s <code className="font-mono-tabular">localStorage</code>.
        </p>
      </div>
      <ul className="text-sm text-[var(--text-secondary)] space-y-2 list-disc pl-5">
        <li>Use the strip secrets toggle whenever exporting JSON workspace backups.</li>
        <li>
          Never commit <code className="font-mono-tabular">.env</code> files or real tokens to GitHub repositories.
        </li>
        <li>
          Use <code className="font-mono-tabular">env.&lt;SLUG&gt;_WEBHOOK_SECRET</code> and{' '}
          <code className="font-mono-tabular">env.&lt;SLUG&gt;_VERIFY_TOKEN</code> in the generated gateway templates.
        </li>
      </ul>
    </Modal>
  );
}
