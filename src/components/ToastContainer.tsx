import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (!toasts.length) return null;

  const iconMap = {
    success: <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--success)]" />,
    error: <AlertCircle className="w-4 h-4 shrink-0 text-[var(--danger)]" />,
    warning: <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--warning)]" />,
    info: <Info className="w-4 h-4 shrink-0 text-[var(--accent)]" />,
  };

  return (
    <div
      className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]"
      aria-live="polite"
    >
      {toasts.map(t => (
        <div
          key={t.id}
          className="surface-card rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 text-sm shadow-lg"
        >
          {iconMap[t.type]}
          <span className="flex-1 text-[var(--text-primary)]">{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="btn-ghost p-1 rounded shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
