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

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = '',
  size = 'md',
  showSubtitle = true,
  variant = 'inline',
}) => {
  const [hasError, setHasError] = useState(false);
  // Orijinal Dikdörtgen EWatt Teknik Servis Logosu (Kalp şekli ve ışık efekti kaldırıldı)
  const logoSrc = '/logo.png';

  const imgHeightClass = 
    size === 'sm' ? 'h-9 sm:h-10' : 
    size === 'lg' ? 'h-24 sm:h-28' : 
    size === 'xl' ? 'h-32 sm:h-36' : 'h-11 sm:h-12';

  const textClass = 
    size === 'sm' ? 'text-xl' : 
    size === 'lg' ? 'text-3xl' : 
    size === 'xl' ? 'text-4xl' : 'text-2xl';

  const flagSize = 
    size === 'sm' ? 12 : 
    size === 'lg' ? 16 : 
    size === 'xl' ? 20 : 14;

  if (variant === 'full') {
    return (
      <div className={`flex flex-col items-center text-center select-none ${className}`}>
        {/* Normal Logo - Beyaz zeminli, temiz, ışıksız */}
        <div className="bg-white p-3 rounded-2xl shadow-sm inline-flex items-center justify-center">
          <img
            src={logoSrc}
            alt="EWatt Teknik Servis Logo"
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
        <div className="flex items-center gap-2.5">
          {/* Header Sol Üst - Dikdörtgen orijinal logo, beyaz boşluklu, kesintisiz tam görünür */}
          <div className="bg-white p-1 sm:p-1.5 rounded-xl shadow-xs shrink-0 inline-flex items-center justify-center">
            <img
              src={logoSrc}
              alt="EWatt Teknik Servis Logo"
              className={`${imgHeightClass} w-auto object-contain shrink-0`}
              onError={() => setHasError(true)}
            />
          </div>

          <div className="flex flex-col leading-none">
            {/* EWatt text with Turkish flag attached tightly to the final 't' */}
            <div className={`${textClass} font-black tracking-tight leading-none flex items-center`}>
              <span className="text-[#5EBE2F]">EW</span>
              <span className="text-[#0090D9]">at</span>
              <span className="text-[#0090D9] relative inline-flex items-center">
                t
                <span className="inline-block ml-0.5 -mt-1">
                  <TurkishFlagIcon size={flagSize} />
                </span>
              </span>
            </div>

            {showSubtitle && (
              <div className="mt-1 flex flex-col">
                <span className="text-[9px] sm:text-[10px] font-black tracking-wider text-white bg-[#0e1b33] px-1.5 py-0.5 rounded border border-[#2D9CDB]/40 inline-block uppercase w-fit">
                  TEKNİK SERVİS
                </span>
                <span className="text-[8px] font-bold text-gray-400 tracking-wider mt-0.5 uppercase hidden sm:inline">
                  ŞARJ • MONTAJ • BAKIM • ONARIM
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Fallback if image fails to load */
        <div className="flex flex-col">
          <div className={`${textClass} font-black tracking-tight leading-none flex items-center`}>
            <span className="text-[#5EBE2F]">EW</span>
            <span className="text-[#0090D9]">at</span>
            <span className="text-[#0090D9] relative inline-flex items-center">
              t
              <span className="inline-block ml-0.5 -mt-1">
                <TurkishFlagIcon size={flagSize} />
              </span>
            </span>
          </div>
          {showSubtitle && (
            <span className="text-[10px] font-extrabold text-[#2ED9A0] tracking-wider mt-0.5 uppercase">
              TEKNİK SERVİS • ŞARJ & MONTAJ
            </span>
          )}
        </div>
      )}
    </div>
  );
};
