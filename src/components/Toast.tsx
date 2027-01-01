import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type { ToastMessage } from '../types/pdf';

interface ToastProps {
  toasts: ToastMessage[];
}

export function ToastStack({ toasts }: ToastProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === 'success' && <CheckCircle2 size={16} color="#22c55e" />}
          {t.kind === 'error' && <AlertCircle size={16} color="#ef4444" />}
          {t.kind === 'info' && <Info size={16} color="#c94a29" />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
