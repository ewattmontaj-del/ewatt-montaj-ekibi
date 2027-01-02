import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

// Sürüm dosyası ne sıklıkla kontrol edilsin (ms).
const CHECK_INTERVAL_MS = 60_000;
// Meşgul olunmayan durumda otomatik yenilemeye kadar beklenecek süre (sn).
const AUTO_RELOAD_SECONDS = 5;

function isVisible(element: Element): boolean {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** Ekranda açık bir modal / tam ekran kaplama var mı? */
function hasOpenModal(): boolean {
  const dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
  for (const dialog of Array.from(dialogs)) {
    if (isVisible(dialog)) return true;
  }

  // Projedeki bazı modallar role="dialog" kullanmıyor; tam ekran kaplama
  // sınıfından da yakalanır.
  const overlays = document.querySelectorAll('[class*="fixed inset-0"]');
  for (const overlay of Array.from(overlays)) {
    if (isVisible(overlay)) return true;
  }

  return false;
}

/** Kullanıcı bir form alanında veya açık bir modalda işlem yapıyor mu? */
function isUserBusy(): boolean {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT' ||
      active.isContentEditable)
  ) {
    return true;
  }

  return hasOpenModal();
}

/**
 * Yeni sürüm bildirimi.
 * Uygulama açıldığında /version.json okunur; paket içine gömülü sürümden
 * farklıysa ekranın altında koyu cam efektli zarif bir kart gösterilir.
 * Kullanıcı form/modal içinde değilse 5 sn sonra ya da uygulama arka plandan
 * öne getirildiğinde sayfa sessizce otomatik yenilenir.
 */
export const UpdateNotification: React.FC = () => {
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(AUTO_RELOAD_SECONDS);
  const [isBusy, setIsBusy] = useState(() => isUserBusy());
  const [isModalOpen, setIsModalOpen] = useState(() => hasOpenModal());
  const [isReloading, setIsReloading] = useState(false);
  const reloadStarted = useRef(false);

  const reloadPage = useCallback(() => {
    if (reloadStarted.current) return;
    reloadStarted.current = true;
    setIsReloading(true);
    window.location.reload();
  }, []);

  const checkVersion = useCallback(
    async (options?: { reloadWhenVisible?: boolean }) => {
      if (reloadStarted.current) return;
      try {
        // base-aware: GitHub Pages alt yolu (/ewatt-montaj-ekibi/) dahil çalışır.
        const versionUrl = `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`;
        const response = await fetch(versionUrl, {
          cache: 'no-store',
        });
        if (!response.ok) return;

        const data = (await response.json()) as { version?: string };
        const version = data?.version;
        if (!version || version === __APP_VERSION__) return;
        if (dismissedVersion === version) return;

        setUpdateVersion(version);

        // Arka plandan dönüldüğünde, aktif işlem yoksa sessizce yenile.
        if (options?.reloadWhenVisible && !isUserBusy()) {
          reloadPage();
        }
      } catch {
        // version.json yoksa (ör. geliştirme sunucusu) sessizce yoksay.
      }
    },
    [dismissedVersion, reloadPage],
  );

  useEffect(() => {
    checkVersion();

    const interval = window.setInterval(checkVersion, CHECK_INTERVAL_MS);

    // Sekmeye geri dönüldüğünde tekrar kontrol et / hazırsa sessizce yenile.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkVersion({ reloadWhenVisible: true });
      }
    };
    const handleFocus = () => {
      void checkVersion();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [checkVersion]);

  // Form odağı / açık modal durumunu izle; meşguliyet bitince geri sayım devam eder.
  useEffect(() => {
    const refreshBusy = () => {
      setIsBusy(isUserBusy());
      setIsModalOpen(hasOpenModal());
    };
    const handleFocusOut = () => window.setTimeout(refreshBusy, 0);
    const observer = new MutationObserver(refreshBusy);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'aria-modal'],
    });

    document.addEventListener('focusin', refreshBusy);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', refreshBusy);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const showCard = Boolean(updateVersion) && dismissedVersion !== updateVersion;

  // Yeni sürüm tespit edildiğinde geri sayımı başlat.
  useEffect(() => {
    if (updateVersion) setCountdown(AUTO_RELOAD_SECONDS);
  }, [updateVersion]);

  // Meşgul değilse ve sekme görünürse 5 saniye sonunda sessizce yenile.
  useEffect(() => {
    if (!showCard || isBusy || isReloading || document.visibilityState !== 'visible') return;
    if (countdown <= 0) {
      reloadPage();
      return;
    }
    const timer = window.setTimeout(() => setCountdown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [showCard, isBusy, isReloading, countdown, reloadPage]);

  // Açık modalın üzerine binmesin; modal kapanınca yeniden görünür.
  if (!showCard || isModalOpen) return null;

  const handleDismiss = () => {
    if (updateVersion) setDismissedVersion(updateVersion);
  };

  return (
    <div
      className="fixed inset-x-2 sm:inset-x-auto sm:right-6 z-[80] flex justify-center sm:justify-end pointer-events-none"
      style={{ bottom: 'max(env(safe-area-inset-bottom, 0px), 24px)' }}
    >
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex items-center gap-2 sm:gap-3 w-full max-w-sm sm:w-auto px-3 sm:px-3.5 py-2 sm:py-2.5 bg-slate-900/95 backdrop-blur-md border border-emerald-500/40 shadow-2xl rounded-2xl text-slate-100"
      >
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 animate-ping opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-semibold tracking-tight text-white whitespace-nowrap">
            Yeni güncelleme hazır
          </p>
          <p className="text-[10px] sm:text-[11px] text-slate-400 leading-tight whitespace-nowrap">
            {isBusy
              ? 'İşlem bitince güncellenecek'
              : `${countdown} sn içinde otomatik yenilenecek`}
          </p>
        </div>

        <button
          type="button"
          onClick={reloadPage}
          disabled={isReloading}
          className="inline-flex items-center justify-center gap-1.5 shrink-0 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 disabled:opacity-70 text-slate-950 text-[11px] sm:text-xs font-bold transition-colors cursor-pointer shadow-sm shadow-emerald-500/20"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isReloading ? 'animate-spin' : ''}`} />
          <span>{isReloading ? 'Yenileniyor...' : 'Şimdi Güncelle'}</span>
        </button>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Daha Sonra"
          title="Daha Sonra"
          className="inline-flex items-center justify-center shrink-0 p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default UpdateNotification;
