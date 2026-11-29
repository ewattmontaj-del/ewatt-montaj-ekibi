import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
  /** Ekranda kalma süresi (ms). Varsayılan 4000. */
  durationMs?: number;
  /** Tıklanınca çalışacak eylem (örn. ilgili cihaz kartına kaydırma). */
  onClick?: () => void;
}

interface ToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:bottom-5 z-50 flex flex-col gap-2 max-w-full sm:max-w-sm pointer-events-none pb-[env(safe-area-inset-bottom)]">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          // Supabase içeren bildirimler görsel olarak gizlenir; state ve zamanlayıcı korunur.
          style={{ display: /supabase/i.test(toast.text) ? 'none' : undefined }}
          role={toast.onClick ? 'button' : undefined}
          tabIndex={toast.onClick ? 0 : undefined}
          title={toast.onClick ? 'Cihaz kartına gitmek için tıklayın' : undefined}
          onClick={
            toast.onClick
              ? () => {
                  toast.onClick?.();
                  onDismiss(toast.id);
                }
              : undefined
          }
          onKeyDown={
            toast.onClick
              ? (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toast.onClick?.();
                    onDismiss(toast.id);
                  }
                }
              : undefined
          }
          className={`pointer-events-auto flex items-center justify-between p-3.5 sm:p-4 rounded-xl bg-white text-[#2B2B2B] border border-slate-300 w-full ${
            toast.onClick ? 'cursor-pointer hover:border-[#5EBE2F] hover:shadow-md transition-all' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 pr-2">
            {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-[#5EBE2F] shrink-0" />}
            {toast.type === 'error' && <AlertCircle className="w-5 h-5 text-[#0090D9] shrink-0" />}
            {toast.type === 'info' && <Info className="w-5 h-5 text-[#0090D9] shrink-0" />}
            <span className="text-xs sm:text-sm font-bold text-[#2B2B2B] break-words">{toast.text}</span>
          </div>
          <button
            onClick={(event) => {
              event.stopPropagation();
              onDismiss(toast.id);
            }}
            className="text-[#3A3A3A] hover:text-[#2B2B2B] p-1 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
