import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ArrowUpCircle } from 'lucide-react';

// Sürüm dosyası ne sıklıkla kontrol edilsin (ms).
const CHECK_INTERVAL_MS = 60_000;

/**
 * Yeni sürüm bildirimi.
 * Uygulama açıldığında /version.json okunur; paket içine gömülü sürümden
 * farklıysa ekranın üstünde kapatılamayan bir çubuk gösterilir.
 * Sayfa yenilenene kadar çubuk ekranda kalır.
 */
export const UpdateNotification: React.FC = () => {
  const [hasUpdate, setHasUpdate] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const checkVersion = useCallback(async () => {
    try {
      // base-aware: GitHub Pages alt yolu (/ewatt-montaj-ekibi/) dahil çalışır.
      const versionUrl = `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`;
      const response = await fetch(versionUrl, {
        cache: 'no-store',
      });
      if (!response.ok) return;

      const data = (await response.json()) as { version?: string };
      if (!data?.version) return;

      // Paket içindeki sürümle karşılaştır.
      if (data.version !== __APP_VERSION__) {
        setHasUpdate(true);
      }
    } catch {
      // version.json yoksa (ör. geliştirme sunucusu) sessizce yoksay.
    }
  }, []);

  useEffect(() => {
    checkVersion();

    const interval = window.setInterval(checkVersion, CHECK_INTERVAL_MS);

    // Sekmeye geri dönüldüğünde tekrar kontrol et.
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') checkVersion();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', checkVersion);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', checkVersion);
    };
  }, [checkVersion]);

  const handleReload = () => {
    setIsReloading(true);
    window.location.reload();
  };

  if (!hasUpdate) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="sticky top-0 z-[100] w-full bg-[#F59E0B] text-[#2B2B2B] border-b-2 border-[#B45309] shadow-lg"
    >
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 px-4 py-2.5 text-center sm:text-left">
        <div className="flex items-center gap-2">
          <ArrowUpCircle className="w-5 h-5 shrink-0" />
          <span className="text-sm sm:text-base font-black">
            Yeni güncelleme geldi - Lütfen sayfayı yenileyin
          </span>
        </div>

        <button
          type="button"
          onClick={handleReload}
          disabled={isReloading}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2B2B2B] hover:bg-black active:bg-black disabled:opacity-70 text-white text-sm font-black transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${isReloading ? 'animate-spin' : ''}`} />
          <span>{isReloading ? 'Yenileniyor...' : 'Yenile'}</span>
        </button>
      </div>
    </div>
  );
};

export default UpdateNotification;
