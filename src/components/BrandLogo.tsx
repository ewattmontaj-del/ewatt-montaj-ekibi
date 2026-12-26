import React, { useState } from 'react';
import { EWATT_LOGO_SRC, EWATT_SYMBOL_SRC } from '../lib/brand';

interface BrandLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showSubtitle?: boolean;
  variant?: 'inline' | 'full';
}

// Keskin, yuvarlak Türk bayrağı SVG'si. Emoji kullanılmaz; Windows'ta "TR" olarak bozulmaz.
export const TurkishFlagIcon: React.FC<{ size?: number; className?: string }> = ({
  size,
  className = '',
}) => (
  <svg
    {...(size ? { width: size, height: size } : {})}
    viewBox="0 0 24 24"
    aria-label="Türkiye"
    role="img"
    className={`inline-block aspect-square shrink-0 rounded-full overflow-hidden ring-1 ring-black/15 dark:ring-white/30 select-none align-middle ${className}`}
    style={size ? { minWidth: size, minHeight: size } : undefined}
  >
    <circle cx="12" cy="12" r="12" fill="#E30A17" />
    <circle cx="11.1" cy="12" r="5.85" fill="#FFFFFF" />
    <circle cx="12.9" cy="12" r="4.65" fill="#E30A17" />
    <polygon
      points="14.63,9.9 15.23,11.55 16.88,11.55 15.53,12.6 16.05,14.1 14.63,13.05 13.2,14.1 13.73,12.6 12.38,11.55 14.03,11.55"
      fill="#FFFFFF"
    />
  </svg>
);

interface CorporateTitleProps {
  className?: string;
  /** header: kompakt mobil ölçek — auth: giriş — footer: açıklamalı kurumsal satır */
  variant?: 'header' | 'auth' | 'footer';
  showSubtitle?: boolean;
  /** light zeminli yüzeylerde (fiş / müşteri sayfası) sabit koyu ton kullanılır. */
  tone?: 'auto' | 'dark';
  /** 320px gibi dar ekranlarda başlığı satıra indirerek kırpılmasını önler. */
  wrapOnMobile?: boolean;
  /** Mobilde (<768px) alt satırı gizler (varsayılan: false — mobilde de görünür). */
  hideSubtitleOnMobile?: boolean;
  /** Çok dar ekranlarda (<380px) "| STK • MFG • SRV" bloğunu gizler. */
  hideTaglineOnNarrow?: boolean;
}

/**
 * Kurumsal başlık: EWATT | STK • MFG • SRV
 * Mobil: sıkı harf aralığı + tek satır — Masaüstü: dengeli tracking-wider.
 * min-w-0 sayesinde yanındaki butonlar sıkışmaz; rozet kırpılmaz.
 */
export const CorporateTitle: React.FC<CorporateTitleProps> = ({
  className = '',
  variant = 'header',
  showSubtitle = true,
  tone = 'auto',
  wrapOnMobile = false,
  hideSubtitleOnMobile,
  hideTaglineOnNarrow = false,
}) => {
  const isAuth = variant === 'auth';
  const subtitleHiddenOnMobile = hideSubtitleOnMobile ?? false;

  if (variant === 'footer') {
    const titleTone = tone === 'dark' ? 'text-[#2B2B2B]' : 'theme-text-primary';
    const suffixTone = tone === 'dark' ? 'text-[#3A3A3A]' : 'text-gray-300';
    const mutedTone = tone === 'dark' ? 'text-[#6B7280]' : 'text-gray-400';

    return (
      <div
        className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-snug sm:text-xs ${className}`}
      >
        <span className={`inline-flex whitespace-nowrap items-center gap-1.5 font-extrabold ${titleTone}`}>
          EWATT
          <TurkishFlagIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
        </span>
        <span className="whitespace-nowrap font-light text-[#2D9CDB]" aria-hidden="true">
          |
        </span>
        <span className={`whitespace-nowrap font-semibold ${titleTone}`}>
          STK <span className="font-bold text-[#5EBE2F]">•</span> MFG{' '}
          <span className="font-bold text-[#2D9CDB]">•</span> SRV
        </span>
        <span className={`w-full whitespace-nowrap sm:w-auto ${suffixTone}`}>
          <span className={`mr-1 ${mutedTone}`} aria-hidden="true">
            —
          </span>
          Stok, Üretim &amp; Teknik Servis Takip Sistemi
        </span>
      </div>
    );
  }

  // Açık zeminli dış takip sayfalarında tema koyu olsa bile başlık koyu kalmalıdır.
  const headerTone = tone === 'dark' ? 'text-[#2B2B2B]' : 'theme-text-primary';

  return (
    <div className={`flex flex-col min-w-0 select-none ${className}`}>
      <div
        className={`leading-normal py-0.5 min-w-0 ${
          wrapOnMobile ? 'whitespace-normal sm:whitespace-nowrap' : 'break-words sm:whitespace-nowrap sm:truncate'
        } ${headerTone} tracking-tight sm:tracking-normal ${
          isAuth ? 'text-base sm:text-xl' : 'text-xs sm:text-base'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span className="font-extrabold">EWATT</span>
          <TurkishFlagIcon
            className={
              isAuth
                ? 'w-3.5 h-3.5 sm:w-4 sm:h-4'
                : 'w-3 h-3 sm:w-3.5 sm:h-3.5'
            }
          />
        </span>
        <span
          className={`${
            hideTaglineOnNarrow ? 'max-[380px]:hidden' : 'inline'
          } whitespace-nowrap`}
        >
          {' '}
          <span className="mx-0.5 sm:mx-1 font-light text-[#8FD3FF]" aria-hidden="true">
            |
          </span>{' '}
          <span className="font-semibold tracking-tight sm:tracking-wider">
            STK <span className="font-bold text-[#5EBE2F]">•</span> MFG{' '}
            <span className="font-bold text-[#2D9CDB]">•</span> SRV
          </span>
        </span>
      </div>
      {showSubtitle && (
        <div
          className={`${
            subtitleHiddenOnMobile ? 'hidden md:block' : 'block'
          } whitespace-nowrap truncate mt-0.5 font-semibold text-gray-400 ${
            isAuth
              ? 'text-[10px] tracking-wider sm:text-xs sm:tracking-[0.14em]'
              : 'text-[10px] tracking-wider sm:text-[11px] sm:tracking-[0.14em]'
          }`}
        >
          STOK • ÜRETİM • TEKNİK SERVİS
        </div>
      )}
    </div>
  );
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = '',
  size = 'md',
  showSubtitle = true,
  variant = 'inline',
}) => {
  const [hasError, setHasError] = useState(false);

  const imgHeightClass =
    size === 'sm'
      ? 'h-9 sm:h-10'
      : size === 'lg'
        ? 'h-24 sm:h-28'
        : size === 'xl'
          ? 'h-32 sm:h-36'
          : 'h-[34px]';

  if (variant === 'full') {
    return (
      <div className={`flex flex-col items-center text-center select-none ${className}`}>
        {/* Logo - beyaz zeminli, kurumsal çerçeveli (login dışı kullanımlar için korunur) */}
        <div className="logo-pulse-ring relative bg-white p-3 rounded-2xl shadow-sm ring-1 ring-slate-200/50 inline-flex items-center justify-center">
          <img
            src={EWATT_LOGO_SRC}
            alt="EWatt Logo"
            className={`${imgHeightClass} w-auto object-contain shrink-0`}
            onError={() => setHasError(true)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-2 sm:gap-3 select-none min-w-0 ${className}`}>
      {!hasError ? (
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {/* Header logosu: kutusuz/şeffaf araba+fiş simgesi, gömülü alt yazı yok */}
          <img
            src={EWATT_SYMBOL_SRC}
            alt="EWatt Logo"
            className={`${imgHeightClass} w-auto shrink-0`}
            style={{ objectFit: 'contain' }}
            onError={() => setHasError(true)}
          />

          {showSubtitle && (
            <CorporateTitle
              className="ml-0.5 sm:ml-1 min-w-0 flex-1"
              hideTaglineOnNarrow={true}
              hideSubtitleOnMobile={false}
            />
          )}
        </div>
      ) : (
        /* Fallback if image fails to load */
        <CorporateTitle
          className="min-w-0 flex-1"
          showSubtitle={showSubtitle}
          hideTaglineOnNarrow={true}
          hideSubtitleOnMobile={false}
        />
      )}
    </div>
  );
};
