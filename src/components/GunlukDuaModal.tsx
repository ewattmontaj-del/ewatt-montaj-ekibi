import React, { useEffect, useMemo, useState } from 'react';
import { X, RefreshCw, BookOpenCheck } from 'lucide-react';
import {
  GUNLUK_DUALAR,
  DUA_NEVER_SHOW_KEY,
  DUA_SESSION_KEY,
  DUA_STORAGE_KEY,
  type GunlukDua,
} from '../data/gunlukDualar';

interface GunlukDuaModalProps {
  /** Oturum açmış kullanıcı adı (isteğe bağlı, selamlama için). */
  userName?: string;
  /** Uygulama teması */
  theme?: 'dark' | 'light';
}

function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: Storage, key: string, value: string) {
  try {
    storage.setItem(key, value);
  } catch {
    // storage erişilemezse sessizce geç (özel pencere vb.)
  }
}

function safeRemove(storage: Storage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

function readShownIds(): string[] {
  const raw = safeGet(localStorage, DUA_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
    return [];
  } catch {
    return [];
  }
}

function writeShownIds(ids: string[]) {
  safeSet(localStorage, DUA_STORAGE_KEY, JSON.stringify(ids));
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Tekrarsız seçim: tüm havuz gösterilene kadar aynı dua tekrar gelmez. */
function pickNextDua(excludeId?: string): { dua: GunlukDua; nextShownIds: string[] } {
  const allIds = GUNLUK_DUALAR.map((d) => d.id);
  let shown = readShownIds().filter((id) => allIds.includes(id));

  // Havuz tamamen gösterildiyse döngüyü sıfırla
  if (shown.length >= allIds.length) {
    shown = [];
  }

  let remaining = GUNLUK_DUALAR.filter((d) => !shown.includes(d.id));

  // "Başka Dua Oku" için mevcut duayı mümkünse hariç tut
  if (excludeId && remaining.length > 1) {
    const withoutCurrent = remaining.filter((d) => d.id !== excludeId);
    if (withoutCurrent.length > 0) remaining = withoutCurrent;
  }

  const chosen = pickRandom(remaining);
  const nextShownIds = [...shown, chosen.id];
  return { dua: chosen, nextShownIds };
}

const BismillahSvg: React.FC = () => (
  <svg
    viewBox="0 0 120 28"
    className="w-40 sm:w-52 h-auto mx-auto"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <defs>
      <linearGradient id="bismillahGold" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#D4AF37" />
        <stop offset="50%" stopColor="#F6E27A" />
        <stop offset="100%" stopColor="#C9A227" />
      </linearGradient>
    </defs>
    <text
      x="60"
      y="18"
      textAnchor="middle"
      fontSize="16"
      fontFamily="'Amiri', 'Traditional Arabic', 'Scheherazade New', serif"
      fill="url(#bismillahGold)"
      style={{ letterSpacing: '0.5px' }}
    >
      ﷽
    </text>
  </svg>
);

const GeometricBanner: React.FC = () => {
  // Pure SVG Islamic geometric pattern - no external images
  return (
    <div className="relative w-full h-24 sm:h-28 overflow-hidden bg-gradient-to-br from-[#0B162B] via-[#13233F] to-[#0e1b33]">
      <svg
        className="absolute inset-0 w-full h-full"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern id="islamicStar" x="0" y="0" width="60" height="60" patternUnits="userSpaceOnUse">
            <g fill="none" stroke="#D4AF37" strokeWidth="0.6" opacity="0.35">
              <polygon points="30,2 36,18 54,18 40,28 46,44 30,34 14,44 20,28 6,18 24,18" />
              <circle cx="30" cy="30" r="10" />
              <circle cx="30" cy="30" r="18" />
              <path d="M30 0 L30 60 M0 30 L60 30" opacity="0.25" />
              <path d="M0 0 L60 60 M60 0 L0 60" opacity="0.12" />
            </g>
            <g fill="none" stroke="#2D9CDB" strokeWidth="0.4" opacity="0.12">
              <rect x="12" y="12" width="36" height="36" rx="2" transform="rotate(45 30 30)" />
            </g>
          </pattern>
          <pattern id="islamicStarSmall" x="30" y="30" width="60" height="60" patternUnits="userSpaceOnUse">
            <g fill="none" stroke="#F6E27A" strokeWidth="0.4" opacity="0.18">
              <circle cx="30" cy="30" r="5" />
              <path d="M30 20 L30 40 M20 30 L40 30" />
            </g>
          </pattern>
          <linearGradient id="bannerGlow" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#2D9CDB" stopOpacity="0.10" />
            <stop offset="50%" stopColor="#D4AF37" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#0B162B" stopOpacity="0.0" />
          </linearGradient>
          <linearGradient id="goldLine" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0" />
            <stop offset="20%" stopColor="#D4AF37" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#F6E27A" stopOpacity="1" />
            <stop offset="80%" stopColor="#D4AF37" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="centerGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#islamicStar)" />
        <rect width="100%" height="100%" fill="url(#islamicStarSmall)" />
        <rect width="100%" height="100%" fill="url(#bannerGlow)" />
        <ellipse cx="50%" cy="55%" rx="38%" ry="45%" fill="url(#centerGlow)" />
        {/* Corner ornaments */}
        <g stroke="#D4AF37" strokeWidth="1" fill="none" opacity="0.55">
          <path d="M10 10 L40 10 M10 10 L10 40" />
          <path d="M10 10 Q25 10 25 25" opacity="0.5" />
          <circle cx="10" cy="10" r="2" fill="#D4AF37" opacity="0.6" />
        </g>
        <g stroke="#D4AF37" strokeWidth="1" fill="none" opacity="0.55" transform="translate(100%,0) scale(-1,1)">
          <path d="M10 10 L40 10 M10 10 L10 40" />
          <path d="M10 10 Q25 10 25 25" opacity="0.5" />
          <circle cx="10" cy="10" r="2" fill="#D4AF37" opacity="0.6" />
        </g>
        <g stroke="#D4AF37" strokeWidth="1" fill="none" opacity="0.55" transform="translate(0,100%) scale(1,-1)">
          <path d="M10 10 L40 10 M10 10 L10 40" />
          <path d="M10 10 Q25 10 25 25" opacity="0.5" />
          <circle cx="10" cy="10" r="2" fill="#D4AF37" opacity="0.6" />
        </g>
        <g stroke="#D4AF37" strokeWidth="1" fill="none" opacity="0.55" transform="translate(100%,100%) scale(-1,-1)">
          <path d="M10 10 L40 10 M10 10 L10 40" />
          <path d="M10 10 Q25 10 25 25" opacity="0.5" />
          <circle cx="10" cy="10" r="2" fill="#D4AF37" opacity="0.6" />
        </g>
        {/* Bottom gold line */}
        <rect x="0" y="calc(100% - 3px)" width="100%" height="3" fill="url(#goldLine)" />
        {/* Top thin gold line */}
        <rect x="0" y="0" width="100%" height="2" fill="url(#goldLine)" opacity="0.7" />
      </svg>

      {/* Center medallion - Turkish flag */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex flex-col items-center justify-center">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-[#D4AF37]/85 overflow-hidden shadow-[0_0_24px_rgba(212,175,55,0.22)] ring-1 ring-[#F6E27A]/30 bg-[#E30A17]">
            <svg
              viewBox="0 0 120 120"
              className="w-full h-full block"
              xmlns="http://www.w3.org/2000/svg"
              role="img"
              aria-label="Türk Bayrağı"
            >
              <defs>
                <radialGradient id="flagSheen" cx="35%" cy="30%" r="80%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.1" />
                  <stop offset="100%" stopColor="#000000" stopOpacity="0.12" />
                </radialGradient>
              </defs>
              <rect width="120" height="120" fill="#E30A17" />
              {/* Crescent */}
              <circle cx="46" cy="60" r="26" fill="#FFFFFF" />
              <circle cx="52.5" cy="60" r="21" fill="#E30A17" />
              {/* Star (pointing left, toward crescent opening) */}
              <polygon
                fill="#FFFFFF"
                points="66,60 73.6,57.53 73.6,49.54 78.3,56.01 85.9,53.53 81.2,60 85.9,66.47 78.3,63.99 73.6,70.46 73.6,62.47"
              />
              <rect width="120" height="120" fill="url(#flagSheen)" />
            </svg>
          </div>
        </div>
      </div>

      {/* Soft vignette */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#0B162B]/60 via-transparent to-[#0B162B]/20 pointer-events-none" />
    </div>
  );
};

export const GunlukDuaModal: React.FC<GunlukDuaModalProps> = ({ userName, theme = 'dark' }) => {
  const [open, setOpen] = useState(false);
  const [dua, setDua] = useState<GunlukDua | null>(null);
  const [neverShow, setNeverShow] = useState(false);
  const [visible, setVisible] = useState(false); // for enter animation

  useEffect(() => {
    // "Bu cihazda bir daha gösterme" kalıcı olarak işaretlendiyse açma
    const never = safeGet(localStorage, DUA_NEVER_SHOW_KEY) === '1';
    if (never) return;

    // Aynı tarayıcı oturumunda tekrar açılmasın
    const seenThisSession = safeGet(sessionStorage, DUA_SESSION_KEY) === '1';
    if (seenThisSession) return;

    const { dua: picked, nextShownIds } = pickNextDua();
    setDua(picked);
    writeShownIds(nextShownIds);
    safeSet(sessionStorage, DUA_SESSION_KEY, '1');
    setOpen(true);
    // trigger enter animation
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
  }, []);

  const close = (persistNever = false) => {
    if (persistNever || neverShow) {
      safeSet(localStorage, DUA_NEVER_SHOW_KEY, '1');
    }
    setVisible(false);
    window.setTimeout(() => setOpen(false), 180);
  };

  const handleShowAnother = () => {
    const { dua: next, nextShownIds } = pickNextDua(dua?.id);
    setDua(next);
    writeShownIds(nextShownIds);
  };

  const safeName = useMemo(() => {
    if (!userName) return null;
    const trimmed = userName.trim();
    if (!trimmed) return null;
    return trimmed.split(/\s+/)[0];
  }, [userName]);

  if (!open || !dua) return null;

  const isLight = theme === 'light';

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 transition-all duration-200 ${
        visible ? 'bg-black/60 backdrop-blur-[2px]' : 'bg-black/0'
      }`}
      aria-modal="true"
      role="dialog"
      aria-label="EWATT Günün Duası"
      onClick={(e) => {
        if (e.target === e.currentTarget) close(false);
      }}
    >
      <div
        className={`relative w-full max-w-[450px] overflow-hidden rounded-2xl border shadow-2xl transition-all duration-200 ${
          visible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-3 scale-[0.98]'
        } ${
          isLight
            ? 'bg-white border-slate-200 text-slate-800'
            : 'bg-[#13233F] border-[#2D9CDB]/20 text-slate-100'
        }`}
        style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.4), 0 0 0 1px rgba(212,175,55,0.10)' }}
      >
        {/* Banner */}
        <div className="relative">
          <GeometricBanner />

          {/* Top bar over banner */}
          <div className="absolute top-0 left-0 right-0 flex items-start justify-between p-2.5 sm:p-3">
            <div className="flex items-center gap-2">
              <div className="px-2 py-0.5 rounded-md bg-[#0B162B]/70 border border-[#D4AF37]/40 backdrop-blur-sm">
                <span className="text-[10px] sm:text-[11px] font-black tracking-[0.22em] text-[#F6E27A]">
                  EWATT
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0B162B]/70 border border-[#D4AF37]/40 backdrop-blur-sm">
                <BookOpenCheck className="w-3 h-3 text-[#F6E27A]" />
                <span className="text-[9px] font-bold tracking-[0.18em] text-[#F6E27A]">
                  GÜNÜN DUASI
                </span>
              </div>
              <button
                onClick={() => close(false)}
                className="w-8 h-8 rounded-full bg-black/30 hover:bg-black/50 border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Kapat"
                title="Kapat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Mobile badge under top row */}
          <div className="absolute bottom-2 left-0 right-0 flex sm:hidden justify-center">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0B162B]/70 border border-[#D4AF37]/40 backdrop-blur-sm">
              <BookOpenCheck className="w-3 h-3 text-[#F6E27A]" />
              <span className="text-[9px] font-bold tracking-[0.18em] text-[#F6E27A]">
                GÜNÜN DUASI
              </span>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="px-4 sm:px-5 pt-3 sm:pt-3.5 pb-3 sm:pb-3.5">
          {/* Bismillah */}
          <div className="text-center mb-2.5">
            <p
              className="text-xl sm:text-2xl font-semibold tracking-wide"
              style={{
                fontFamily: "'Amiri', 'Traditional Arabic', 'Scheherazade New', serif",
                color: '#C9A227',
                lineHeight: 1.5,
              }}
              dir="rtl"
              lang="ar"
            >
              بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ
            </p>
            <p className={`mt-0.5 text-[10px] sm:text-[11px] tracking-[0.22em] uppercase font-semibold ${isLight ? 'text-amber-700/80' : 'text-[#D4AF37]/75'}`}>
              Bismillahirrahmanirrahim
            </p>
            <div className="mt-2 flex items-center justify-center gap-2.5">
              <span className="h-px w-10 sm:w-16 bg-gradient-to-r from-transparent to-[#D4AF37]/70" />
              <span className="w-1 h-1 rotate-45 bg-[#D4AF37]/70" />
              <span className="h-px w-10 sm:w-16 bg-gradient-to-l from-transparent to-[#D4AF37]/70" />
            </div>
          </div>

          {/* Category pill */}
          <div className="flex justify-center mb-2.5">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide border ${
                isLight
                  ? 'bg-slate-100 text-slate-700 border-slate-200'
                  : 'bg-[#0e1b33] text-[#E8D5A0] border-[#D4AF37]/25'
              }`}
            >
              {dua.category}
            </span>
          </div>

          {/* Arabic */}
          <div
            className={`rounded-xl px-3 sm:px-4 py-2.5 sm:py-3 mb-2.5 border ${
              isLight ? 'bg-[#FBF8EF] border-[#E8D9A8]' : 'bg-[#0e1b33]/70 border-[#D4AF37]/15'
            }`}
          >
            <p
              dir="rtl"
              lang="ar"
              className={`text-center text-[18px] sm:text-[22px] leading-[1.8] sm:leading-[1.85] font-medium ${
                isLight ? 'text-[#1f3a2f]' : 'text-[#F3ECD2]'
              }`}
              style={{
                fontFamily: "'Amiri', 'Traditional Arabic', 'Scheherazade New', 'Noto Naskh Arabic', serif",
                wordSpacing: '0.06em',
              }}
            >
              {dua.arabic}
            </p>
          </div>

          {/* Turkish meaning */}
          <div className="mb-2.5 text-center px-1 sm:px-2">
            <p className={`text-[12px] sm:text-[13px] leading-relaxed ${isLight ? 'text-slate-700' : 'text-slate-200'}`}>
              <span className={`font-semibold ${isLight ? 'text-slate-800' : 'text-[#D4AF37]'}`}>Anlamı: </span>
              <span className="italic">“{dua.turkish}”</span>
            </p>
          </div>

          {/* Source */}
          <div className="flex justify-center mb-2.5">
            <p
              className={`inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] px-2.5 py-1 rounded-lg border ${
                isLight
                  ? 'text-slate-600 bg-slate-50 border-slate-200'
                  : 'text-slate-300/90 bg-white/5 border-white/10'
              }`}
            >
              <span className="font-semibold text-[#C9A227]">Kaynak:</span>
              <span>{dua.source}</span>
            </p>
          </div>

          {/* Wish */}
          <div className={`text-center px-3 sm:px-4 py-2 rounded-lg mb-3 ${isLight ? 'bg-slate-50 border border-slate-100' : 'bg-[#0e1b33]/60 border border-white/5'}`}>
            <p className={`text-[11px] sm:text-xs leading-relaxed font-medium ${isLight ? 'text-slate-700' : 'text-slate-200/90'}`}>
              {safeName ? `${safeName}, ` : ''}Allah işlerimize kolaylık, kazancımıza bereket versin. Hayırlı ve verimli çalışmalar dileriz.
            </p>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              onClick={() => close(false)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1f9d63] hover:bg-[#188754] text-white font-bold text-[13px] shadow-md shadow-emerald-900/20 transition-colors cursor-pointer"
            >
              <span>İyi Çalışmalar</span>
              <span aria-hidden="true">→</span>
            </button>
            <button
              onClick={handleShowAnother}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border font-semibold text-[13px] transition-colors cursor-pointer ${
                isLight
                  ? 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  : 'bg-slate-800/90 border-slate-700 text-slate-100 hover:bg-slate-700/90'
              }`}
              title="Başka bir dua göster"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Başka Dua Oku</span>
            </button>
          </div>

          {/* Bottom row: checkbox + brand line */}
          <div className={`mt-3 pt-3 border-t border-dashed flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
            <label className={`inline-flex items-center gap-2 text-[10px] sm:text-[11px] cursor-pointer select-none whitespace-nowrap ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              <input
                type="checkbox"
                checked={neverShow}
                onChange={(e) => setNeverShow(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-400 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span>Bu cihazda bir daha gösterme</span>
            </label>
            <p className={`text-[9px] tracking-[0.18em] font-semibold uppercase ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
              EWATT • Hayırlı İşler, Bereketli Kazançlar
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
