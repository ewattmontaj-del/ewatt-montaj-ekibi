import React, { useState } from 'react';

interface BrandLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showSubtitle?: boolean;
  variant?: 'inline' | 'full';
}

// Crisp circular Turkish Flag SVG attached tightly to the 't'
export const TurkishFlagIcon: React.FC<{ size?: number; className?: string }> = ({ 
  size = 14, 
  className = '' 
}) => (
  <svg 
    width={size} 
    height={size} 
    viewBox="0 0 32 32" 
    className={`inline-block rounded-full shadow-xs shrink-0 select-none align-middle ${className}`}
    style={{ minWidth: size, minHeight: size }}
  >
    <title>Türkiye</title>
    <circle cx="16" cy="16" r="16" fill="#E30A17" />
    <circle cx="14.8" cy="16" r="7.8" fill="#FFFFFF" />
    <circle cx="17.2" cy="16" r="6.2" fill="#E30A17" />
    <polygon 
      points="19.5,13.2 20.3,15.4 22.5,15.4 20.7,16.8 21.4,18.8 19.5,17.4 17.6,18.8 18.3,16.8 16.5,15.4 18.7,15.4" 
      fill="#FFFFFF" 
    />
  </svg>
);

interface CorporateTitleProps {
  className?: string;
  /** header: kompakt mobil ölçek • auth: giriş ekranı için bir beden büyük */
  variant?: 'header' | 'auth';
  showSubtitle?: boolean;
}

/**
 * Kurumsal başlık: EWATT | STK • MFG • SRV
 * Mobil: sıkı harf aralığı + tek satır • Masaüstü: dengeli tracking-wider.
 * Noktalar logonun yeşil / mavi tonlarıyla vurgulanır.
 * min-w-0 + truncate sayesinde yanındaki butonlar asla sıkışmaz.
 */
export const CorporateTitle: React.FC<CorporateTitleProps> = ({
  className = '',
  variant = 'header',
  showSubtitle = true,
}) => {
  const isAuth = variant === 'auth';

  return (
    <div className={`flex flex-col min-w-0 select-none ${className}`}>
      <div
        className={`whitespace-nowrap truncate leading-tight theme-text-primary tracking-tight sm:tracking-normal ${
          isAuth ? 'text-base sm:text-xl' : 'text-xs sm:text-base'
        }`}
      >
        <span className="font-extrabold">EWATT</span>{' '}
        <span className="mx-0.5 sm:mx-1 font-light text-[#8FD3FF]" aria-hidden="true">
          |
        </span>{' '}
        <span className="font-semibold tracking-tight sm:tracking-wider">
          STK <span className="font-bold text-[#5EBE2F]">•</span> MFG{' '}
          <span className="font-bold text-[#2D9CDB]">•</span> SRV
        </span>
      </div>
      {showSubtitle && (
        <div
          className={`whitespace-nowrap truncate mt-0.5 font-semibold text-gray-400 tracking-normal ${
            isAuth
              ? 'text-[11px] sm:text-xs sm:tracking-[0.14em]'
              : 'text-[9px] sm:text-[11px] sm:tracking-[0.14em]'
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
  // Yeni EWatt STK-MFG-SRV logosu (header, giriş ve ortak marka alanları)
  const logoSrc = '/ewatt-logo.png';

  const imgHeightClass = 
    size === 'sm' ? 'h-9 sm:h-10' : 
    size === 'lg' ? 'h-24 sm:h-28' : 
    size === 'xl' ? 'h-32 sm:h-36' : 'h-11 sm:h-12';

  if (variant === 'full') {
    return (
      <div className={`flex flex-col items-center text-center select-none ${className}`}>
        {/* Normal Logo - Beyaz zeminli, temiz, ışıksız */}
        <div className="logo-pulse-ring relative bg-white p-3 rounded-2xl shadow-sm inline-flex items-center justify-center">
          <img
            src={logoSrc}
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
          {/* Header Sol Üst - Yeni EWatt logosu, beyaz kutu içinde object-contain */}
          <div className="logo-pulse-ring relative bg-white p-1 sm:p-1.5 rounded-xl shadow-xs shrink-0 inline-flex items-center justify-center">
            <img
              src={logoSrc}
              alt="EWatt Logo"
              className={`${imgHeightClass} w-auto object-contain shrink-0`}
              onError={() => setHasError(true)}
            />
          </div>

          {showSubtitle && <CorporateTitle className="ml-0.5 sm:ml-1 min-w-0 flex-1" />}
        </div>
      ) : (
        /* Fallback if image fails to load */
        <CorporateTitle className="min-w-0 flex-1" showSubtitle={showSubtitle} />
      )}
    </div>
  );
};
