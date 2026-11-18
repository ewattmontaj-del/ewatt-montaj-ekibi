import React, { useEffect, useState } from 'react';
import { ArrowUpCircle, Download, RefreshCw } from 'lucide-react';
import {
  getDesktopApi,
  type DesktopUpdateStatus as DesktopUpdateStatusPayload,
} from '../desktop/desktopBridge';

/**
 * Masaüstü (Electron) otomatik güncelleme durum çubuğu.
 *
 * - İndirme sürerken "Yeni sürüm indiriliyor" ve yüzde gösterilir.
 * - İndirme bitince "Güncelleme hazır" + "Şimdi yeniden başlat" / "Sonra".
 * - Aktif bir stok/satış/fiş işlemi varsa erteleme uyarısı gösterilir.
 *
 * Tarayıcıda (window.ewattDesktop yoksa) hiçbir şey render etmez.
 */
export const DesktopUpdateStatus: React.FC = () => {
  const [status, setStatus] = useState<DesktopUpdateStatusPayload | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const api = getDesktopApi();
    if (!api) return;

    return api.onUpdateStatus((next) => {
      setStatus(next);
      if (next.state === 'downloading' || next.state === 'downloaded') {
        setDismissed(false);
      }
    });
  }, []);

  const api = getDesktopApi();
  if (!api || !status || dismissed) return null;

  if (status.state === 'downloading') {
    const percent = Math.min(100, Math.max(0, status.percent ?? 0));
    return (
      <div
        role="status"
        aria-live="polite"
        className="sticky top-0 z-[100] w-full bg-[#2563EB] text-white border-b-2 border-[#1D4ED8] shadow-lg"
      >
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 px-4 py-2.5 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 shrink-0" />
            <span className="text-sm sm:text-base font-black">
              Yeni sürüm indiriliyor
              {status.version ? ` (v${status.version})` : ''} — %{percent}
            </span>
          </div>
          <div className="w-full sm:w-48 h-2 rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full bg-white transition-all duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (status.state === 'downloaded') {
    const versionText = status.version ? ` (v${status.version})` : '';
    const deferred = Boolean(status.deferred);
    return (
      <div
        role="alert"
        aria-live="assertive"
        className={`sticky top-0 z-[100] w-full border-b-2 shadow-lg ${
          deferred
            ? 'bg-[#F59E0B] text-[#2B2B2B] border-[#B45309]'
            : 'bg-[#10B981] text-white border-[#047857]'
        }`}
      >
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 px-4 py-2.5 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <ArrowUpCircle className="w-5 h-5 shrink-0" />
            <span className="text-sm sm:text-base font-black">
              {deferred
                ? `Güncelleme hazır${versionText} — aktif işlem nedeniyle yeniden başlatma ertelendi`
                : `Güncelleme hazır${versionText}.`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => api.restartNow()}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-black transition-colors cursor-pointer ${
                deferred
                  ? 'bg-[#2B2B2B] hover:bg-black active:bg-black text-white'
                  : 'bg-white hover:bg-slate-100 active:bg-slate-200 text-[#065F46]'
              }`}
            >
              <RefreshCw className="w-4 h-4" />
              <span>Şimdi yeniden başlat</span>
            </button>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className={`inline-flex items-center justify-center px-4 py-1.5 rounded-lg text-sm font-black transition-colors cursor-pointer ${
                deferred
                  ? 'bg-black/10 hover:bg-black/20 text-[#2B2B2B]'
                  : 'bg-black/15 hover:bg-black/25 text-white'
              }`}
            >
              Sonra
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};

export default DesktopUpdateStatus;
