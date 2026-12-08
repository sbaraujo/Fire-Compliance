import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  const styles =
    toast.kind === 'success'
      ? 'border-[#15803D]/30 bg-white text-[#0A2540]'
      : toast.kind === 'error'
      ? 'border-[#B91C1C]/40 bg-white text-[#7F1D1D]'
      : 'border-[#1677A8]/30 bg-white text-[#0A2540]';

  const Icon =
    toast.kind === 'success'
      ? CheckCircle2
      : toast.kind === 'error'
      ? AlertCircle
      : Info;

  const iconColor =
    toast.kind === 'success'
      ? 'text-[#15803D]'
      : toast.kind === 'error'
      ? 'text-[#B91C1C]'
      : 'text-[#1677A8]';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-lg border px-4 py-3 shadow-lg max-w-md no-print ${styles}`}
    >
      <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} aria-hidden="true" />
      <p className="text-sm leading-snug">{toast.text}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dispensar aviso"
        className="ml-1 p-1 text-[#687786] hover:text-[#0A2540] transition-colors shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
