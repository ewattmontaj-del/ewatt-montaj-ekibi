import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { formatDateTR, formatDateTimeTR } from '../utils/dateFormat';

export const cardCls = 'neon-glow-card rounded-2xl border border-[#1E3A5F]';

export const inputCls =
  'w-full min-h-11 sm:min-h-0 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-base sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0] transition-colors';

export const btnPrimary =
  'inline-flex min-h-11 sm:min-h-0 items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-bold text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const btnSecondary =
  'inline-flex min-h-11 sm:min-h-0 items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#152a4e] border border-[#2D9CDB]/40 text-gray-200 font-bold text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const btnGhost =
  'inline-flex min-h-10 sm:min-h-0 items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0e1b33] hover:bg-[#152a4e] border border-[#2D9CDB]/30 text-gray-300 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50';

export const btnDanger =
  'inline-flex min-h-10 sm:min-h-0 items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-950/50 hover:bg-red-900/60 border border-red-500/40 text-red-300 font-bold text-xs transition-colors cursor-pointer';

export const Field: React.FC<{
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ label, hint, required, children, className }) => (
  <label className={`block ${className || ''}`}>
    <span className="block text-xs font-bold text-gray-300 mb-1.5">
      {label}
      {required && <span className="text-red-400"> *</span>}
    </span>
    {children}
    {hint && <span className="block text-[11px] text-gray-500 mt-1">{hint}</span>}
  </label>
);

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: 'green' | 'red' | 'amber' | 'blue' | 'gray';
}> = ({ children, tone = 'gray' }) => {
  const tones: Record<string, string> = {
    green: 'bg-emerald-950/50 text-emerald-300 border-emerald-500/40',
    red: 'bg-red-950/50 text-red-300 border-red-500/40',
    amber: 'bg-amber-950/50 text-amber-300 border-amber-500/40',
    blue: 'bg-sky-950/50 text-sky-300 border-sky-500/40',
    gray: 'bg-[#0e1b33] text-gray-300 border-[#2D9CDB]/30',
  };
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${tones[tone]}`}
      title={typeof children === 'string' ? children : undefined}
    >
      <span className="truncate">{children}</span>
    </span>
  );
};

/**
 * Malzeme / kart kodu rozeti: kodu olan parÃ§alarda adÄ±n yanÄ±nda gÃ¶sterilir.
 * AÃ§Ä±k tema: aÃ§Ä±k zemin + koyu yazÄ±; koyu tema: koyu zemin + aÃ§Ä±k yazÄ±.
 * Renkler index.css'teki `part-code-badge` kurallarÄ±yla data-theme deÄŸerine
 * gÃ¶re seÃ§ilir; genel aÃ§Ä±k-tema override'larÄ± rozetin kontrastÄ±nÄ± bozamaz.
 */
export const PartCodeBadge: React.FC<{ code: string; className?: string }> = ({
  code,
  className = '',
}) => (
  <span
    title={`ÃœrÃ¼n / Kart Kodu: ${code}`}
    className={`part-code-badge inline-flex max-w-full items-center rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-slate-800 truncate ${className}`}
  >
    {code}
  </span>
);

export const Modal: React.FC<{
  open: boolean;
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  /** Ãœst Ã§ubukta, kapatma dÃ¼ÄŸmesinin solunda gÃ¶sterilen aksiyonlar. */
  headerActions?: React.ReactNode;
  /** Panel geniÅŸliÄŸini Ã¶zelleÅŸtirir (Ã¶r. A4 Ã¶nizleme iÃ§in max-w-5xl). */
  panelClassName?: string;
  /** Ãœst katmanda aÃ§Ä±lmasÄ± gereken modallar iÃ§in z-index sÄ±nÄ±fÄ±. */
  zIndexClass?: string;
}> = ({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
  headerActions,
  panelClassName,
  zIndexClass = 'z-50',
}) => {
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
      className={`fixed inset-0 ${zIndexClass} flex items-start sm:items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${
          panelClassName ?? (wide ? 'max-w-3xl' : 'max-w-xl')
        } my-auto flex max-h-[calc(100dvh-24px)] flex-col rounded-2xl bg-[#13233F] border border-[#2D9CDB]/40 shadow-2xl overflow-hidden`}
      >
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 px-4 sm:px-5 py-4 border-b border-[#2D9CDB]/20">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-black text-white">{title}</h3>
            {subtitle && <div className="text-xs text-gray-400 mt-0.5 break-words sm:truncate">{subtitle}</div>}
          </div>
          {headerActions && (
            <div className="flex flex-wrap items-center justify-end gap-2">{headerActions}</div>
          )}
          <button
            onClick={onClose}
            className="p-2 sm:p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#0e1b33] transition-colors cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-5 py-4">{children}</div>
        {footer && (
          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-[#2D9CDB]/20 bg-[#0e1b33]/50 flex items-center justify-end gap-2 flex-wrap">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="text-center py-10 px-4">
    {icon && <div className="flex justify-center text-gray-500 mb-3">{icon}</div>}
    <p className="text-sm font-bold text-gray-300">{title}</p>
    {description && <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">{description}</p>}
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

export const Spinner: React.FC<{ label?: string }> = ({ label }) => (
  <div className="flex items-center justify-center gap-3 py-12 text-sm font-bold text-[#2ED9A0]">
    <span className="w-5 h-5 rounded-full border-2 border-[#2ED9A0] border-t-transparent animate-spin" />
    <span>{label || 'YÃ¼kleniyor...'}</span>
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'green' | 'red' | 'amber' | 'blue';
  icon?: React.ReactNode;
}> = ({ label, value, hint, tone = 'blue', icon }) => {
  const tones: Record<string, string> = {
    green: 'text-[#2ED9A0]',
    red: 'text-red-400',
    amber: 'text-amber-400',
    blue: 'text-[#2D9CDB]',
  };
  return (
    <div className={`${cardCls} p-4 min-w-0`}>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400 break-words min-w-0">{label}</span>
        {icon && <span className={`${tones[tone]} shrink-0`}>{icon}</span>}
      </div>
      <div className={`mt-2 text-xl sm:text-2xl font-black break-words ${tones[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] text-gray-500 mt-0.5 break-words">{hint}</div>}
    </div>
  );
};

export function formatDateTime(value?: string | null): string {
  if (!value) return 'â€”';
  return formatDateTimeTR(value, value);
}

export function formatDate(value?: string | null): string {
  if (!value) return 'â€”';
  return formatDateTR(value, value);
}
