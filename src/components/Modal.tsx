import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidth?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, title, onClose, maxWidth = 'max-w-xl', children, footer }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bss-modal-title"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`surface-card rounded-xl w-full ${maxWidth} max-h-[90vh] flex flex-col overflow-hidden`}>
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
          <h2 id="bss-modal-title" className="text-base sm:text-lg font-semibold text-[var(--text-primary)] truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost p-1.5 rounded-lg shrink-0"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2 bg-[var(--bg-elevated)]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
