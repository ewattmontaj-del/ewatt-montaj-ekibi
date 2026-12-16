/**
 * Elektronik Kart Dizgi & DIP Ara Stok ekranı.
 *
 * `role === 'dizgi'` hesapları uygulama içinde yalnızca bu ekranı görür.
 * Yalnızca dizgi paketleri ve DIP ara stok bakiyeleri okunur; SMD/DIP adımları
 * ilerletilebilir. Yeni paket, silme ve QC onayı bu ekranda bulunmaz.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Layers3,
  Moon,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { EWATT_LOGO_SRC } from '../lib/brand';
import {
  getPushPermissionState,
  initPushForUser,
  isPushConfigured,
  playNotificationSound,
  requestPushPermission,
} from '../notifications';
import { showBrowserNotification } from '../lib/pushNotifications';
import {
  addLocalAppNotification,
  getAppNotifications,
  getUnreadCount,
  markAllRead,
  notifyApp,
  onAppNotificationsChange,
  setNotificationAudience,
  startNotificationSync,
  type NotificationAudience,
} from '../lib/appNotifications';
import { isDipRole, isSmdRole, notificationUnit, normalizeRole } from '../lib/roles';
import { formatDateTimeTR } from '../utils/dateFormat';
import { normalizeSerialSearch } from '../utils/serialNormalize';

import { formatDateTime } from './ui';
import {
  dizgiBolumGrubu,
  dizgiDurumLabel,
  dizgiFirmaAdi,
  dizgiOzetHesapla,
  dizgiPortalAktifMi,
} from './dizgi';
import {
  aboneDizgiPortal,
  fetchDizgiPortalFeed,
  tamamlaDizgiSmd,
  updateDizgiPublic,
} from './stokApi';
import { AppUser } from '../types';
import { DizgiPortalKayit } from './types';

type Tema = 'light' | 'dark';

interface DizgiPortalPageProps {
  /** Ana EWATT kabuğunun içinde gösterilir; kendi başlığı/rotasını çizmez. */
  embedded?: boolean;
  /** Uygulama teması; gömülü modda Header'daki tema seçiciyle senkron kalır. */
  theme?: Tema;
  user?: AppUser | null;
}

const THEME_KEY = 'ewatt_dizgi_theme';
const TAMAMLANAN_DURUMLAR = ['ewatt_devredildi', 'stok_onaylandi'];

/**
 * Portal adım kutuları. Tek akış: SMD → DIP Ara Stok → DIP → KK.
 * `smd_teslim_alindi`/`smd_diziliyor` aynı SMD adımında, `smd_ara_stokta`
 * DIP ara stok adımında gösterilir.
 */
const PORTAL_ADIMLAR = [
  'Kartlar Teslim Alındı',
  'SMD Diziliyor',
  'DIP Ara Stokta',
  'DIP Diziliyor',
  'Kalite Kontrol (EWATT Montaj Ekibi)',
] as const;

/** Durum → aktif adım indeksi. 5 = tüm adımlar tamamlandı. */
function portalAdimIndex(durum: string | null | undefined): number {
  switch (durum) {
    case 'gonderildi':
      return 0;
    case 'smd_teslim_alindi':
    case 'smd_diziliyor':
      return 1;
    case 'smd_ara_stokta':
      return 2;
    case 'dip_devredildi':
    case 'dip_diziliyor':
      return 3;
    case 'ewatt_devredildi':
      return 4;
    case 'stok_onaylandi':
      return 5;
    default:
      return 0;
  }
}

/** Profesyonel adım kutucukları: geçmiş yeşil, aktif mavi, teslim bekleyen amber. */
function PortalAdimKutulari({ durum, koyu }: { durum: string | null | undefined; koyu: boolean }) {
  const aktifIndex = portalAdimIndex(durum);
  /**
   * Yönetici DIP'e devrettiğinde paket doğrudan "DIP Diziliyor" olmaz; atölye
   * paketi teslim alana kadar DIP adımı "Teslim Bekliyor" olarak işaretlenir.
   * (Not: buton metni "DIP Dizgiye Gönder" — arka planda dip_devredildi durumunda açılır)
   */
  const teslimBekliyor = durum === 'dip_devredildi';
  return (
    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-5">
      {PORTAL_ADIMLAR.map((baslik, index) => {
        const tamamlandi = aktifIndex > index;
        const sirada = aktifIndex === index && teslimBekliyor;
        const aktif = aktifIndex === index && !teslimBekliyor;
        return (
          <div
            key={baslik}
            title={baslik}
            className={`min-w-0 rounded-xl border p-2.5 transition-colors ${
              tamamlandi
                ? koyu
                  ? 'border-emerald-400/50 bg-emerald-400/10'
                  : 'border-emerald-300 bg-emerald-50'
                : aktif
                  ? koyu
                    ? 'border-sky-400/70 bg-sky-400/10 ring-2 ring-sky-400/30'
                    : 'border-sky-400 bg-sky-50 ring-2 ring-sky-400/30'
                  : sirada
                    ? koyu
                      ? 'border-amber-400/70 bg-amber-400/10 ring-2 ring-amber-400/30'
                      : 'border-amber-400 bg-amber-50 ring-2 ring-amber-400/30'
                    : koyu
                      ? 'border-slate-700 bg-slate-800/40 opacity-70'
                      : 'border-slate-200 bg-slate-50 opacity-70'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-black ${
                  tamamlandi
                    ? 'bg-emerald-500 text-white'
                    : aktif
                      ? 'bg-sky-500 text-white'
                      : sirada
                        ? 'bg-amber-500 text-white'
                        : koyu
                          ? 'bg-slate-700 text-slate-300'
                          : 'bg-slate-200 text-slate-600'
                }`}
              >
                {tamamlandi ? <CheckCircle2 className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <span
                className={`min-w-0 text-[10px] font-bold leading-tight ${
                  tamamlandi
                    ? koyu
                      ? 'text-emerald-200'
                      : 'text-emerald-800'
                    : aktif
                      ? koyu
                        ? 'text-sky-200'
                        : 'text-sky-800'
                      : sirada
                        ? koyu
                          ? 'text-amber-200'
                          : 'text-amber-800'
                        : koyu
                          ? 'text-slate-400'
                          : 'text-slate-500'
                }`}
              >
                {baslik}
              </span>
            </div>
            <div
              className={`mt-1.5 text-[9px] font-black tracking-[0.08em] ${
                tamamlandi
                  ? koyu
                    ? 'text-emerald-300'
                    : 'text-emerald-700'
                  : aktif
                    ? koyu
                      ? 'text-sky-300'
                      : 'text-sky-700'
                    : sirada
                      ? koyu
                        ? 'text-amber-300'
                        : 'text-amber-700'
                      : koyu
                        ? 'text-slate-500'
                        : 'text-slate-400'
              }`}
            >
              {tamamlandi ? 'TAMAMLANDI' : aktif ? 'ŞU AN' : sirada ? 'TESLİM BEKLİYOR' : 'BEKLİYOR'}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function temaBaslat(): Tema {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function durumRengi(durum: string | null | undefined, koyu: boolean): string {
  if (durum === 'dip_devredildi') {
    return koyu
      ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
      : 'border-amber-200 bg-amber-50 text-amber-700';
  }
  if (durum === 'dip_diziliyor') {
    return koyu
      ? 'border-violet-400/40 bg-violet-400/10 text-violet-200'
      : 'border-violet-200 bg-violet-50 text-violet-700';
  }
  if (durum === 'smd_diziliyor' || durum === 'smd_teslim_alindi' || durum === 'gonderildi') {
    return koyu
      ? 'border-sky-400/40 bg-sky-400/10 text-sky-200'
      : 'border-sky-200 bg-sky-50 text-sky-700';
  }
  if (TAMAMLANAN_DURUMLAR.includes(durum || '')) {
    return koyu
      ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
      : 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
  return koyu
    ? 'border-slate-600 bg-slate-800 text-slate-300'
    : 'border-slate-200 bg-slate-50 text-slate-600';
}

type PortalHizliFiltre = 'hepsi' | 'araStok' | 'smd' | 'kk' | 'tamamlandi';

const PORTAL_FILTRE_ETIKET: Record<PortalHizliFiltre, string> = {
  hepsi: 'Tümü',
  araStok: 'DIP Ara Stokta Bekleyen',
  smd: "SMD'de Aktif",
  kk: 'KK Bekleyen',
  tamamlandi: 'Tamamlanan',
};

const kisaDurumLabel = (durum: string | null | undefined): string => {
  if (durum === 'smd_ara_stokta') return 'DIP Ara Stokta';
  if (['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'].includes(durum || '')) return 'SMD İşlemde';
  if (durum === 'dip_devredildi') return 'DIP Teslim Bekliyor';
  if (durum === 'dip_diziliyor') return 'DIP İşlemde';
  if (durum === 'ewatt_devredildi') return 'KK Bekliyor';
  if (durum === 'stok_onaylandi') return 'Tamamlandı';
  return durum || '—';
};

/** Kısa durum rozeti; tam aşama açıklaması title tooltip'inde. */
function KisaDurumRozeti({ durum, koyu }: { durum: string | null | undefined; koyu: boolean }) {
  return (
    <span
      title={dizgiDurumLabel(durum || '')}
      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-black whitespace-nowrap ${durumRengi(durum, koyu)}`}
    >
      {kisaDurumLabel(durum)}
    </span>
  );
}

/** Rol bazlı üst başlık metni; tema renkleri dokunulmaz. */
function atolyeBaslikMetni(rolNorm: string): string {
  if (rolNorm === 'smd') return 'SMD Atölyesi — SMD Kart Dizgi Üretim Takip Sistemi';
  if (rolNorm === 'dip') return 'DIP Dizgi Atölyesi — DIP Kart Dizgi Üretim Takip Sistemi';
  return 'Elektronik Kart Dizgi & DIP Ara Stok';
}

/** Tek kompakt arama kutusu; X ile anında temizlenir. */
function PortalArama({
  value,
  onChange,
  koyu,
}: {
  value: string;
  onChange: (value: string) => void;
  koyu: boolean;
}) {
  return (
    <div className="relative w-full sm:w-64">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <input
        value={value}
        onChange={(event) => onChange(normalizeSerialSearch(event.target.value))}
        placeholder="Barkod / Paket / Kart Ara"
        aria-label="Barkod, paket veya kart ara"
        className={`min-h-[44px] w-full rounded-xl border pl-8 pr-9 text-xs outline-none sm:min-h-0 ${
          koyu
            ? 'border-slate-600 bg-slate-800 text-slate-100 placeholder:text-slate-500'
            : 'border-slate-300 bg-white text-slate-700 placeholder:text-slate-400'
        }`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          title="Aramayı temizle"
          aria-label="Aramayı temizle"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-emerald-500"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * SVG dairesel ilerleme halkası. Tema renklerini bozmamak için kenar ve metin
 * tonları `koyu` parametresiyle mevcut paletten (slate/sky/emerald) türetilir.
 */
function DurumHalkasi({
  pct,
  label,
  tamamlandi,
  koyu,
  accent = 'text-sky-600',
}: {
  pct: number;
  label: string;
  tamamlandi: boolean;
  koyu: boolean;
  accent?: string;
}) {
  const border = koyu ? 'border-slate-700' : 'border-slate-200';
  const bg = koyu ? 'bg-slate-800/50' : 'bg-white';
  const track = koyu ? 'text-slate-600' : 'text-slate-200';
  const circleColor = tamamlandi ? 'text-emerald-500' : accent;
  const circleBg = koyu ? 'bg-emerald-500/15' : 'bg-emerald-50';
  const metinRenk = koyu ? 'text-slate-100' : 'text-[#2B2B2B]';
  const metinAlt = koyu ? 'text-slate-400' : 'text-slate-500';
  const dashOffset = 150 - (pct / 100) * 150; // r=24 -> cevre ~150.8
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-3">
      <div className="relative">
        <svg className="shrink-0" viewBox="0 0 56 56">
          <circle cx="28" cy="28" r="24" stroke="currentColor" strokeWidth="4" fill="none" className={track} />
          <circle
            cx="28"
            cy="28"
            r="24"
            stroke="currentColor"
            strokeWidth="4"
            fill="none"
            className={circleColor}
            style={{ strokeDasharray: 150, strokeDashoffset: Math.max(0, dashOffset), transition: 'stroke-dashoffset 0.7s ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className={`text-[13px] font-black tabular-nums ${metinRenk}`}>
            {tamamlandi ? '100%' : `${pct}%`}
          </div>
          <div className={`text-[10px] font-semibold ${metinAlt}`}>
            {tamamlandi ? 'Tamamlandı' : 'Devam Ediyor'}
          </div>
        </div>
      </div>
      <div className={`text-[10px] font-bold tracking-wide ${tamamlandi ? (koyu ? 'text-emerald-300' : 'text-emerald-700') : metinAlt}`}>
        {label}
      </div>
      <div className={`w-full h-1.5 rounded-full overflow-hidden ${koyu ? 'bg-slate-700' : 'bg-slate-200'}`}>
        <div
          className={`h-full rounded-full ${tamamlandi ? (koyu ? 'bg-emerald-400' : 'bg-emerald-500') : (koyu ? 'bg-sky-400' : 'bg-sky-500')}`}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
    </div>
  );
}

/** Üst atölye başlık kartı — mevcut lacivert/beyaz tema renkleriyle. */
function AtolyeBaslikKarti({
  baslik,
  koyu,
  metin,
  altMetin,
  kart,
  canliRozet,
  bildirimButonu,
  yenileButonu,
  simdi,
}: {
  baslik: string;
  koyu: boolean;
  metin: string;
  altMetin: string;
  kart: string;
  canliRozet: React.ReactNode;
  bildirimButonu: React.ReactNode;
  yenileButonu: React.ReactNode;
  simdi: Date;
}) {
  const tarih = `${String(simdi.getDate()).padStart(2, '0')}.${String(simdi.getMonth() + 1).padStart(2, '0')}.${simdi.getFullYear()} • ${String(simdi.getHours()).padStart(2, '0')}:${String(simdi.getMinutes()).padStart(2, '0')}`;
  return (
    <div className={`${kart} mb-4 flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Activity className={`shrink-0 h-5 w-5 ${koyu ? 'text-sky-300' : 'text-sky-600'}`} />
          <span className={`truncate font-black tracking-tight sm:text-lg ${metin}`}>{baslik}</span>
        </div>
        <p className={`mt-0.5 text-[10px] font-semibold tracking-wide ${altMetin}`}>
          Canlı üretim durumu • {tarih} (Türkiye saati)
        </p>
      </div>
      <div className="flex items-center gap-2">
        {canliRozet}
        <span className={`hidden sm:inline-block shrink-0 text-[11px] font-bold ${altMetin}`}>
          {tarih}
        </span>
        {bildirimButonu}
        {yenileButonu}
      </div>
    </div>
  );
}

export const DizgiPortalPage: React.FC<DizgiPortalPageProps> = ({ embedded = false, theme, user }) => {
  const [tema, setTema] = useState<Tema>(() => theme || temaBaslat());
  const [kayitlar, setKayitlar] = useState<DizgiPortalKayit[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [islemYapiliyor, setIslemYapiliyor] = useState<string | null>(null);
  const [notlar, setNotlar] = useState<Record<string, string>>({});
  /** `smd_ara_stokta` paketlerinde DIP'e alınacak kısmi adet. */
  const [dipAdetler, setDipAdetler] = useState<Record<string, string>>({});
  /** v35: SMD tamamlama sırasında girilen sağlam/fire/not değerleri. */
  const [smdSaglam, setSmdSaglam] = useState<Record<string, string>>({});
  const [smdFire, setSmdFire] = useState<Record<string, string>>({});
  const [smdFireNot, setSmdFireNot] = useState<Record<string, string>>({});
  const [izinDurumu, setIzinDurumu] = useState('');
  const [bildirimPanel, setBildirimPanel] = useState(false);
  const [bildirimVersion, setBildirimVersion] = useState(0);
  const ilkYuklemeRef = useRef(true);
  const bilinenIdRef = useRef<Set<string>>(new Set());
  const bildirimRef = useRef<HTMLDivElement>(null);
  /** Canlı saat: Türkiye zaman diliminde her dakika yenilenir. */
  const [simdi, setSimdi] = useState<Date>(new Date());

  useEffect(() => {
    const interval = window.setInterval(() => setSimdi(new Date()), 60000);
    return () => window.clearInterval(interval);
  }, []);

  // Hızlı filtre / detay çekmecesi: mevcut liste akışını bozmayan salt UI durumu.
  const [hizliFiltre, setHizliFiltre] = useState<PortalHizliFiltre>('hepsi');
  const [arama, setArama] = useState('');
  const [detayTarget, setDetayTarget] = useState<{ tur: 'paket' | 'araStok'; id: string } | null>(null);
  const [etiketTarget, setEtiketTarget] = useState<{ tur: 'paket' | 'araStok'; id: string } | null>(null);
  /** DIP tamamlama gibi geri alınamaz adımlar için tek satırlık onay. */
  const [onayTarget, setOnayTarget] = useState<{
    baslik: string;
    aciklama: string;
    onayla: () => void;
  } | null>(null);

  const koyu = tema === 'dark';
  /** Bu oturumun bildirim birimi (smd / dip / dizgi / montaj / yonetici). */
  const bildirimKapsami: NotificationAudience = user ? notificationUnit(user.role) : 'dizgi';
  const rolNorm = normalizeRole(user?.role);
  const isSmdOnly = isSmdRole(rolNorm);
  const isDipOnly = isDipRole(rolNorm);
  const portalModu: 'smd' | 'dip' | 'full' = isSmdOnly ? 'smd' : isDipOnly ? 'dip' : 'full';

  useEffect(() => {
    if (theme) {
      setTema(theme);
      return;
    }
    try {
      localStorage.setItem(THEME_KEY, tema);
    } catch {
      // Depolama kapalıysa tema yalnızca bu oturumda kalır.
    }
    document.documentElement.setAttribute('data-theme', tema);
  }, [tema, theme]);

  // Tek bildirim merkezi: kapsam yalnızca dizgi, canlı akış ve yerel geçmiş
  // bu portalda abone edilir (üst zil dizgi hesabında zaten gizli).
  useEffect(() => {
    setNotificationAudience(bildirimKapsami);
    const off = onAppNotificationsChange(() => setBildirimVersion((v) => v + 1));
    const stop = startNotificationSync();
    return () => {
      off();
      stop();
    };
  }, [bildirimKapsami]);

  useEffect(() => {
    if (!bildirimPanel) return;
    const disari = (event: MouseEvent) => {
      if (!bildirimRef.current?.contains(event.target as Node)) setBildirimPanel(false);
    };
    document.addEventListener('mousedown', disari);
    return () => document.removeEventListener('mousedown', disari);
  }, [bildirimPanel]);

  const uyar = useCallback((baslik: string, govde: string) => {
    playNotificationSound();
    showBrowserNotification(baslik, govde);
  }, []);

  const yukle = useCallback(async (silent = false) => {
    if (!silent) setYukleniyor(true);
    try {
      const veri = await fetchDizgiPortalFeed();
      setKayitlar(veri);
      setHata(null);
      if (ilkYuklemeRef.current) {
        bilinenIdRef.current = new Set(veri.map((k) => k.id));
        ilkYuklemeRef.current = false;
      }
    } catch (err: any) {
      const mesaj = String(err?.message || '');
      const kurulumGerekiyor = /could not find the table|schema cache|relation .* does not exist/i.test(mesaj);
      if (!silent) {
        setHata(
          kurulumGerekiyor
            ? 'Canlı dizgi verileri henüz bağlanmadı. Yöneticiden v20 SQL migrasyonunu uygulamasını isteyin.'
            : mesaj || 'Canlı veriler yüklenemedi.'
        );
      }
    } finally {
      if (!silent) setYukleniyor(false);
    }
  }, []);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  // Supabase Realtime: yeni dizgi paketi / DIP talimatı anında düşer ve uyarı verir.
  useEffect(() => {
    const durdur = aboneDizgiPortal((kayit, eventType) => {
      if (eventType === 'INSERT' && !bilinenIdRef.current.has(kayit.id)) {
        const yeni = kayit.kayit_turu === 'ara_stok'
          ? `DIP Ara Stoğa yeni bakiye: ${kayit.part_ad} · ${kayit.adet} adet`
          : `${kayit.takip_kodu || 'Yeni iş'} · ${kayit.adet} adet · ${dizgiDurumLabel(kayit.durum || '')}`;
        const baslik = 'EWATT | STK • MFG • SRV — Dizgi Atölyesi — Yeni Talimat';
        const hedef: 'smd' | 'dip' | 'kk' =
          kayit.kayit_turu === 'ara_stok'
            ? 'dip'
            : ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'].includes(kayit.durum || '')
              ? 'smd'
              : kayit.durum === 'ewatt_devredildi'
                ? 'kk'
                : 'dip';
        uyar(baslik, yeni);
        // Ses + tarayıcı uyarısının yanında tek bildirim geçmişine de yazılır.
        addLocalAppNotification({
          type: 'order',
          category: 'dizgi',
          target: hedef,
          title: baslik,
          body: yeni,
          actor: 'Dizgi Atölyesi',
        });
      }
      bilinenIdRef.current.add(kayit.id);
      void yukle(true);
    });

    const interval = window.setInterval(() => void yukle(true), 20000);
    return () => {
      durdur();
      window.clearInterval(interval);
    };
  }, [uyar, yukle]);

  const aramaMetni = arama.trim().toLocaleLowerCase('tr');
  const metinEslesiyor = (kayit: DizgiPortalKayit) => {
    if (!aramaMetni) return true;
    return `${kayit.takip_kodu || ''} ${kayit.part_ad} ${kayit.part_kod || ''}`
      .toLocaleLowerCase('tr')
      .includes(aramaMetni);
  };

  const paketlerTum = useMemo(
    () =>
      kayitlar.filter(
        (k) =>
          k.kayit_turu === 'paket' &&
          dizgiPortalAktifMi(k.durum) &&
          `${k.takip_kodu || ''} ${k.part_ad} ${k.part_kod || ''}`
            .toLocaleLowerCase('tr')
            .includes(aramaMetni)
      ),
    [kayitlar, aramaMetni]
  );
  // Rol bazlı görünüm: SMD sadece SMD aşamalarını (ara stoğa alınanlar aktif listeden çıkar),
  // DIP sadece DIP aşamalarını görür. Eski 'dizgi'/admin tam görünümü korur.
  const paketler = useMemo(() => {
    if (portalModu === 'smd') {
      return paketlerTum.filter((p) => ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'].includes(String(p.durum || '')));
    }
    if (portalModu === 'dip') {
      return paketlerTum.filter((p) => ['smd_ara_stokta', 'dip_devredildi', 'dip_diziliyor'].includes(String(p.durum || '')));
    }
    return paketlerTum;
  }, [paketlerTum, portalModu]);
  const smdAraStogaGonderilenler = useMemo(() => {
    if (portalModu !== 'smd') return [] as (DizgiPortalKayit & { kayit_turu: 'paket' })[];
    return paketlerTum
      .filter((p) => p.durum === 'smd_ara_stokta')
      .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
  }, [paketlerTum, portalModu]);
  const araStoklar = useMemo(() => {
    return kayitlar.filter(
      (k) =>
        k.kayit_turu === 'ara_stok' &&
        Number(k.adet) > 0 &&
        `${k.takip_kodu || ''} ${k.part_ad} ${k.part_kod || ''}`
          .toLocaleLowerCase('tr')
          .includes(aramaMetni)
    ) as (DizgiPortalKayit & { kayit_turu: 'ara_stok' })[];
  }, [kayitlar, aramaMetni]);
  const enYuksekAraStok = useMemo(
    () => Math.max(1, ...araStoklar.map((k) => Number(k.adet || 0))),
    [araStoklar]
  );

  // Yönetim paneliyle aynı net özet; portal beslemesinde paket ve ara stok
  // satırları birlikte geldiği için tek çağrı yeterlidir.
  const ozet = useMemo(() => dizgiOzetHesapla(kayitlar), [kayitlar]);

  const paketKayitlari = useMemo(
    () => kayitlar.filter((k) => k.kayit_turu === 'paket'),
    [kayitlar]
  );

  const SMD_TAMAMLANAN_DURUMLAR = [
    'smd_ara_stokta',
    'dip_devredildi',
    'dip_diziliyor',
    'ewatt_devredildi',
    'stok_onaylandi',
  ];
  const SMD_AKTIF_DURUMLAR = ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'];
  const DIP_ISLEMDE_DURUMLAR = ['dip_devredildi', 'dip_diziliyor'];

  const adetTopla = (list: DizgiPortalKayit[]) =>
    list.reduce((sum, k) => sum + Math.max(0, Math.trunc(Number(k.adet) || 0)), 0);

  /** SMD Dizgi özeti metrikleri. */
  const smdOzet = useMemo(() => {
    const tamamlananKayitlar = paketKayitlari.filter((k) =>
      SMD_TAMAMLANAN_DURUMLAR.includes(String(k.durum || ''))
    );
    const aktifKayitlar = paketKayitlari.filter((k) =>
      SMD_AKTIF_DURUMLAR.includes(String(k.durum || ''))
    );
    const toplamTalep = adetTopla(paketKayitlari);
    const tamamlanan = tamamlananKayitlar.reduce(
      (sum, k) => sum + Math.max(0, Math.trunc(Number(k.smd_saglam_adet ?? k.adet) || 0)),
      0
    );
    const devamEden = adetTopla(aktifKayitlar);
    const fire = tamamlananKayitlar.reduce(
      (sum, k) => sum + Math.max(0, Math.trunc(Number(k.smd_fire_adet || 0) || 0)),
      0
    );
    const pct = toplamTalep > 0 ? Math.min(100, Math.round((tamamlanan / toplamTalep) * 100)) : 0;
    return { toplamTalep, tamamlanan, devamEden, fire, aktifPaketSayisi: aktifKayitlar.length, pct };
  }, [paketKayitlari]);

  /** DIP Dizgi & DIP Ara Stok özeti metrikleri. */
  const dipOzet = useMemo(() => {
    const dipZincir = paketKayitlari.filter((k) =>
      SMD_TAMAMLANAN_DURUMLAR.includes(String(k.durum || ''))
    );
    const toplamTalep = adetTopla(dipZincir);
    const islemde = adetTopla(
      paketKayitlari.filter((k) => DIP_ISLEMDE_DURUMLAR.includes(String(k.durum || '')))
    );
    const tamamlanan = dipZincir.reduce(
      (sum, k) =>
        sum + (k.durum === 'stok_onaylandi' ? Math.max(0, Math.trunc(Number(k.smd_saglam_adet ?? k.adet) || 0)) : 0),
      0
    );
    const pct = toplamTalep > 0 ? Math.min(100, Math.round((tamamlanan / toplamTalep) * 100)) : 0;
    return { toplamTalep, islemde, tamamlanan, araStok: adetTopla(araStoklar), pct };
  }, [paketKayitlari, araStoklar]);

  /** Tüm SMD'si tamamlanmış paketler (DIP'e geçenler dahil) — completed listesi. */
  const tamamlananPaketler = useMemo(() => {
    return paketKayitlari
      .filter((k) => SMD_TAMAMLANAN_DURUMLAR.includes(String(k.durum || '')))
      .sort(
        (a, b) =>
          String(b.updated_at || b.created_at || '').localeCompare(
            String(a.updated_at || a.created_at || '')
          )
      );
  }, [paketKayitlari]);

  /** KPI kartı seçiliyken tek liste tüm eşleşen kayıtları gösterir. */
  const filtreKayitlar = useMemo(
    () =>
      kayitlar.filter((kayit) => {
        if (hizliFiltre === 'araStok' && kayit.kayit_turu !== 'ara_stok') return false;
        if (hizliFiltre === 'smd' && (kayit.kayit_turu !== 'paket' || dizgiBolumGrubu(kayit.durum) !== 'smd'))
          return false;
        if (hizliFiltre === 'kk' && (kayit.kayit_turu !== 'paket' || kayit.durum !== 'ewatt_devredildi'))
          return false;
        if (
          hizliFiltre === 'tamamlandi' &&
          (kayit.kayit_turu !== 'paket' || kayit.durum !== 'stok_onaylandi')
        )
          return false;
        return metinEslesiyor(kayit);
      }),
    [kayitlar, hizliFiltre, aramaMetni]
  );

  const hizliFiltreDegistir = (filtre: PortalHizliFiltre) => {
    setHizliFiltre((onceki) => (onceki === filtre ? 'hepsi' : filtre));
    setArama('');
  };

  const detayKayit =
    detayTarget?.tur === 'paket'
      ? kayitlar.find((k) => k.id === detayTarget.id) || null
      : detayTarget?.tur === 'araStok'
        ? kayitlar.find((k) => k.id === detayTarget.id) || null
        : null;
  const detayZamanCizelgesi = useMemo(
    () =>
      detayKayit
        ? kayitlar
            .filter(
              (k) =>
                k.kayit_turu === 'paket' &&
                (detayKayit.dizgi_id ? k.dizgi_id === detayKayit.dizgi_id : k.id === detayKayit.id)
            )
            .slice(-20)
            .reverse()
        : [],
    [kayitlar, detayKayit]
  );
  const detayHareketler = useMemo(
    () =>
      detayKayit
        ? kayitlar.filter((k) => k.kayit_turu === 'ara_stok' && k.part_id === detayKayit.part_id)
        : [],
    [kayitlar, detayKayit]
  );
  const etiketKayit = etiketTarget ? kayitlar.find((k) => k.id === etiketTarget.id) || null : null;

  const etiketYazdir = (tur: 'paket' | 'araStok', id: string) => {
    setEtiketTarget({ tur, id });
    window.setTimeout(() => window.print(), 60);
  };

  const kart = `rounded-2xl border transition-colors ${
    koyu ? 'border-slate-700/80 bg-slate-900/70' : 'border-slate-200/90 bg-white'
  } shadow-sm`;
  const metin = koyu ? 'text-slate-100' : 'text-[#2B2B2B]';
  const altMetin = koyu ? 'text-slate-400' : 'text-slate-500';
  const btn = `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer sm:text-sm ${
    koyu ? 'bg-[#2ED9A0] text-slate-950 hover:bg-[#23bf8b]' : 'bg-emerald-600 text-white hover:bg-emerald-500'
  }`;
  const btnYardimci = `inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer ${
    koyu
      ? 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700'
      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
  }`;

  const calistir = async (
    id: string,
    islem: () => Promise<unknown>,
    mesaj: string,
    bildirim?: { target: 'smd' | 'dip' | 'kk'; title: string; body: string }
  ) => {
    setIslemYapiliyor(id);
    setHata(null);
    try {
      await islem();
      await yukle(true);
      if (bildirim) {
        // Hedefli birim bildirimi: yalnız ilgili atölye/ekip listesi ve push'u.
        notifyApp({
          type: 'status',
          category: 'dizgi',
          target: bildirim.target,
          title: bildirim.title,
          body: bildirim.body,
          actor: user?.fullName || 'Dizgi Atölyesi',
        });
      } else {
        uyar('EWATT | STK • MFG • SRV — Dizgi Atölyesi', mesaj);
      }
    } catch (err: any) {
      setHata(err?.message || 'İşlem tamamlanamadı.');
    } finally {
      setIslemYapiliyor(null);
    }
  };

  const bildirimAc = async () => {
    if (!isPushConfigured()) {
      setIzinDurumu('Push bildirimleri bu kurulumda etkin değil.');
      return;
    }
    const izin = await requestPushPermission();
    if (izin) {
      await initPushForUser(user?.id || 'ewatt-dizgi-atolye', {
        role: user?.role || 'dizgi',
        email: user?.email || '',
        fullName: user?.fullName || 'Dizgi Atölyesi',
        isFounder: !!user?.isFounder,
        approvalStatus: user?.approvalStatus || 'approved',
      });
      setIzinDurumu('Bildirimler açık. Yalnızca biriminize gelen dizgi talimatlarında uyarı alacaksınız.');
    } else {
      setIzinDurumu(`Bildirim izni: ${getPushPermissionState()}`);
    }
  };



  const dizgiBildirimleri = useMemo(() => {
    void bildirimVersion;
    return getAppNotifications(bildirimKapsami).slice(0, 20);
  }, [bildirimVersion, bildirimKapsami]);
  const okunmamisDizgi = useMemo(() => {
    void bildirimVersion;
    return getUnreadCount(bildirimKapsami);
  }, [bildirimVersion, bildirimKapsami]);

  const notunuAl = (id: string) => (notlar[id] || '').trim() || null;

  /**
   * Aktif adıma uygun TEK net aksiyon. Listede ve detay çekmecesinde aynı
   * bileşen kullanılır; her geçiş ilgili birime hedefli bildirim üretir.
   */
  const portalAksiyonAlani = (p: DizgiPortalKayit) => {
    const anahtar = p.id;
    const token = p.public_token || '';
    const mesgul = islemYapiliyor === anahtar;
    const not = notunuAl(anahtar);
    const devreDisi = mesgul || !token;
    const ozet = `${p.takip_kodu || '—'} · ${p.part_ad}`;

    switch (p.durum) {
      case 'gonderildi':
        return (
          <button
            type="button"
            className={btn}
            disabled={devreDisi}
            onClick={() => void calistir(
              anahtar,
              () => updateDizgiPublic(token, 'smd_teslim_alindi', not),
              `${p.takip_kodu}: Kartlar teslim alındı.`,
              {
                target: 'smd',
                title: 'Kartlar Teslim Alındı',
                body: `${ozet} · SMD atölyesine teslim edildi.`,
              }
            )}
          >
            <CheckCircle2 className="h-4 w-4" /> Kartları Teslim Al
          </button>
        );
      case 'smd_teslim_alindi':
        return (
          <button
            type="button"
            className={btn}
            disabled={devreDisi}
            onClick={() => void calistir(
              anahtar,
              () => updateDizgiPublic(token, 'smd_diziliyor', not),
              `${p.takip_kodu}: SMD dizgi başladı.`,
              {
                target: 'smd',
                title: 'SMD Dizgi Başladı',
                body: `${ozet} · SMD dizgi işlemine alındı.`,
              }
            )}
          >
            <CheckCircle2 className="h-4 w-4" /> SMD Dizgiyi Başlat
          </button>
        );
      case 'smd_diziliyor': {
        const sagHam = smdSaglam[anahtar];
        const fireHam = smdFire[anahtar];
        const sagVal = sagHam === undefined || sagHam === '' ? p.adet : Math.max(0, Math.trunc(Number(sagHam) || 0));
        const fireVal = fireHam === undefined || fireHam === '' ? 0 : Math.max(0, Math.trunc(Number(fireHam) || 0));
        const toplamGecerli = sagVal + fireVal === p.adet && sagVal > 0 && fireVal >= 0;
        const fireNot = (smdFireNot[anahtar] ?? not ?? '').trim();
        const fireNotGerekli = fireVal > 0 && !fireNot;
        const devreDisiSmd = devreDisi || !toplamGecerli || fireNotGerekli;
        const ozetSonuc = fireVal > 0
          ? `${p.adet} adet -> ${sagVal} sağlam ara stoğa, ${fireVal} arızalı/fire`
          : `${p.adet} adet -> ${sagVal} sağlam ara stoğa`;
        return (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <label className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-bold ${koyu ? 'border-slate-600 bg-slate-800 text-slate-200' : 'border-slate-300 bg-white text-slate-700'}`}>
                <span className="whitespace-nowrap text-[10px] uppercase tracking-wide opacity-80">Sağlam</span>
                <input
                  type="number"
                  min={1}
                  max={p.adet}
                  inputMode="numeric"
                  value={sagHam ?? String(p.adet)}
                  onChange={(event) => {
                    const v = event.target.value;
                    const n = v === '' ? NaN : Math.max(0, Math.trunc(Number(v) || 0));
                    setSmdSaglam((prev) => ({ ...prev, [anahtar]: v }));
                    if (v !== '' && !Number.isNaN(n)) {
                      setSmdFire((prev) => ({ ...prev, [anahtar]: String(Math.max(0, p.adet - n)) }));
                    }
                  }}
                  aria-label={`${p.takip_kodu} sağlam adet`}
                  className={`w-16 min-w-0 rounded-lg border px-2 py-1 text-center font-mono text-sm font-black tabular-nums outline-none ${koyu ? 'border-slate-600 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-900'}`}
                />
              </label>
              <label className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-bold ${koyu ? 'border-slate-600 bg-slate-800 text-slate-200' : 'border-slate-300 bg-white text-slate-700'}`}>
                <span className="whitespace-nowrap text-[10px] uppercase tracking-wide opacity-80">Arızalı/Fire</span>
                <input
                  type="number"
                  min={0}
                  max={p.adet}
                  inputMode="numeric"
                  value={fireHam ?? '0'}
                  onChange={(event) => {
                    const v = event.target.value;
                    const n = v === '' ? NaN : Math.max(0, Math.trunc(Number(v) || 0));
                    setSmdFire((prev) => ({ ...prev, [anahtar]: v }));
                    if (v !== '' && !Number.isNaN(n)) {
                      setSmdSaglam((prev) => ({ ...prev, [anahtar]: String(Math.max(0, p.adet - n)) }));
                    }
                  }}
                  aria-label={`${p.takip_kodu} arızalı/fire adet`}
                  className={`w-16 min-w-0 rounded-lg border px-2 py-1 text-center font-mono text-sm font-black tabular-nums outline-none ${koyu ? 'border-slate-600 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-900'}`}
                />
              </label>
              <span className={`text-[10px] font-semibold ${altMetin}`}>/ Paket: {p.adet}</span>
            </div>
            {fireVal > 0 && (
              <input
                value={smdFireNot[anahtar] ?? ''}
                onChange={(event) => setSmdFireNot((prev) => ({ ...prev, [anahtar]: event.target.value }))}
                placeholder="Arıza / fire notu (zorunlu)"
                aria-label={`${p.takip_kodu} arıza/fire notu`}
                className={`min-h-[44px] w-full rounded-xl border px-3 text-xs outline-none ${koyu ? 'border-amber-500/40 bg-slate-900 text-slate-100 placeholder:text-slate-500' : 'border-amber-300 bg-amber-50 text-slate-800 placeholder:text-slate-400'}`}
              />
            )}
            {!toplamGecerli && (
              <div className={`text-[11px] font-semibold ${koyu ? 'text-rose-300' : 'text-rose-600'}`}>
                Sağlam + arızalı/fire toplamı paket adedine eşit olmalı (ve sağlam &gt; 0).
              </div>
            )}
            {fireNotGerekli && (
              <div className={`text-[11px] font-semibold ${koyu ? 'text-amber-300' : 'text-amber-700'}`}>
                Arızalı/fire adedi girildiğinde not zorunludur.
              </div>
            )}
            <button
              type="button"
              className={btn}
              disabled={devreDisiSmd}
              onClick={() => void calistir(
                anahtar,
                () => tamamlaDizgiSmd(token, 'ara_stok', fireNot || not || null, sagVal, fireVal),
                `${p.takip_kodu}: ${ozetSonuc}.`,
                {
                  target: 'dip',
                  title: fireVal > 0 ? 'SMD Tamamlandı - Fire Ayrıldı' : 'SMD Tamamlandı - DIP Ara Stoğa Aktarıldı',
                  body: `${ozet} - ${ozetSonuc}.${fireNot ? ` Not: ${fireNot}` : ''}`,
                }
              )}
            >
              <Layers3 className="h-4 w-4" /> SMD Tamamlandı → DIP Ara Stoğa Aktar
            </button>
          </div>
        );
      }
      case 'smd_ara_stokta': {
        const ham = dipAdetler[anahtar];
        const secilen = ham === undefined || ham === '' ? p.adet : Math.trunc(Number(ham) || 0);
        const gecerli = secilen >= 1 && secilen <= p.adet;
        return (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-xs font-bold ${
                koyu ? 'border-slate-600 bg-slate-800 text-slate-200' : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              <span className="whitespace-nowrap text-[10px] uppercase tracking-wide opacity-80">DIP adedi</span>
              <input
                type="number"
                min={1}
                max={p.adet}
                inputMode="numeric"
                value={ham ?? String(p.adet)}
                onChange={(event) => setDipAdetler((prev) => ({ ...prev, [anahtar]: event.target.value }))}
                aria-label={`${p.takip_kodu} için DIP'e alınacak adet`}
                className={`w-16 min-w-0 rounded-lg border px-2 py-1 text-center font-mono text-sm font-black tabular-nums outline-none ${
                  koyu ? 'border-slate-600 bg-slate-900 text-white' : 'border-slate-300 bg-slate-50 text-slate-900'
                }`}
              />
              <span className="whitespace-nowrap text-[10px] opacity-70">/ {p.adet}</span>
            </label>
            <button
              type="button"
              className={btn}
              disabled={devreDisi || !gecerli}
              onClick={() => void calistir(
                anahtar,
                () => updateDizgiPublic(token, 'dip_devredildi', not, secilen),
                `${p.takip_kodu}: ${secilen} adet DIP dizgiye devredildi.`,
                {
                  target: 'dip',
                  title: 'DIP Dizgiye Devredildi — Teslim Bekliyor',
                  body: `${ozet} · ${secilen} adet DIP dizgiye devredildi${
                    secilen < p.adet ? `, ${p.adet - secilen} adet ara stokta bekliyor` : ''
                  }. Atölye paketi teslim alınca DIP dizgi başlayacak.`,
                }
              )}
            >
              <Layers3 className="h-4 w-4" /> DIP Dizgiye Gönder
            </button>
          </div>
        );
      }
      case 'dip_devredildi': {
        const teslimBekleyenler = (p.dip_aktarimlari || []).filter((a) => a.durum === 'dip_devredildi');
        if (teslimBekleyenler.length > 1) {
          return (
            <div className="flex min-w-0 flex-col gap-2">
              <div className={`text-[11px] font-semibold ${altMetin}`}>
                Bu pakette {teslimBekleyenler.length} DIP aktarımı teslim bekliyor. İşlem yapılacak aktarımı seçin:
              </div>
              <div className="flex flex-wrap gap-2">
                {teslimBekleyenler.map((aktarim) => (
                  <button
                    key={aktarim.no}
                    type="button"
                    className={btn}
                    disabled={devreDisi}
                    onClick={() => void calistir(
                      anahtar,
                      () => updateDizgiPublic(token, 'dip_diziliyor', not, null, aktarim.no),
                      `${p.takip_kodu}: Aktarım #${aktarim.no} (${aktarim.adet} adet) teslim alındı, DIP dizgi başladı.`,
                      {
                        target: 'dip',
                        title: `DIP Paketi Teslim Alındı — Aktarım #${aktarim.no}`,
                        body: `${ozet} — Aktarım #${aktarim.no} (${aktarim.adet} adet) teslim alındı, DIP dizgi başladı.`,
                      }
                    )}
                  >
                    <Layers3 className="h-4 w-4" /> Aktarım #{aktarim.no} ({aktarim.adet} adet) — Teslim Al ve Dizgiyi Başlat
                  </button>
                ))}
              </div>
            </div>
          );
        }
        const tekBekleyenNo = teslimBekleyenler.length === 1 ? teslimBekleyenler[0].no : null;
        return (
          <button
            type="button"
            className={btn}
            disabled={devreDisi}
            onClick={() => void calistir(
              anahtar,
              () => updateDizgiPublic(token, 'dip_diziliyor', not, null, tekBekleyenNo),
              `${p.takip_kodu}: DIP paketi teslim alındı, dizgi başladı.`,
              {
                target: 'dip',
                title: 'DIP Paketi Teslim Alındı — Dizgi Başladı',
                body: `${ozet} — DIP paketi teslim alındı, DIP dizgi işlemine başlandı.`,
              }
            )}
          >
            <Layers3 className="h-4 w-4" /> {tekBekleyenNo ? `Aktarım #${tekBekleyenNo} (${teslimBekleyenler[0].adet} adet) — Teslim Al ve Dizgiyi Başlat` : 'DIP Paketi Teslim Al ve Dizgiyi Başlat'}
          </button>
        );
      }
      case 'dip_diziliyor': {
        const devamEdenler = (p.dip_aktarimlari || []).filter((a) => a.durum === 'dip_diziliyor');
        if (devamEdenler.length > 1) {
          return (
            <div className="flex min-w-0 flex-col gap-2">
              <div className={`text-[11px] font-semibold ${altMetin}`}>
                Bu pakette {devamEdenler.length} DIP aktarımı devam ediyor. Kalite kontrole gönderilecek aktarımı seçin:
              </div>
              <div className="flex flex-wrap gap-2">
                {devamEdenler.map((aktarim) => (
                  <button
                    key={aktarim.no}
                    type="button"
                    className={btn}
                    disabled={devreDisi}
                    onClick={() => setOnayTarget({
                      baslik: `Aktarım #${aktarim.no} — Kalite Kontrol`,
                      aciklama: `${aktarim.adet} adet (Aktarım #${aktarim.no}) DIP dizgi tamamlandı, EWATT Montaj Ekibi Kalite Kontrole gönderilsin mi?`,
                      onayla: () => {
                        void calistir(
                          anahtar,
                          () => updateDizgiPublic(token, 'ewatt_devredildi', not, null, aktarim.no),
                          `${p.takip_kodu}: Aktarım #${aktarim.no} kalite kontrole gönderildi.`,
                          {
                            target: 'kk',
                            title: `DIP Tamamlandı — Aktarım #${aktarim.no} KK Bekliyor`,
                            body: `${ozet} — Aktarım #${aktarim.no} (${aktarim.adet} adet) DIP tamamlandı, kalite kontrol bekleniyor.`,
                          }
                        );
                      },
                    })}
                  >
                    <ShieldCheck className="h-4 w-4" /> Aktarım #{aktarim.no} ({aktarim.adet} adet) — DIP Tamamlandı / Kalite Kontrole Gönder
                  </button>
                ))}
              </div>
            </div>
          );
        }
        const tekDevamNo = devamEdenler.length === 1 ? devamEdenler[0].no : null;
        const tekDevamAdet = devamEdenler.length === 1 ? devamEdenler[0].adet : p.adet;
        const aktarimEtiketi = tekDevamNo ? `Aktarım #${tekDevamNo} (${tekDevamAdet} adet) — ` : '';
        return (
          <button
            type="button"
            className={btn}
            disabled={devreDisi}
            onClick={() => setOnayTarget({
              baslik: 'DIP Tamamlandı — Kalite Kontrol',
              aciklama: `${tekDevamAdet} adet DIP dizgi tamamlandı, EWATT Montaj Ekibi Kalite Kontrole gönderilsin mi?`,
              onayla: () => {
                void calistir(
                  anahtar,
                  () => updateDizgiPublic(token, 'ewatt_devredildi', not, null, tekDevamNo),
                  `${p.takip_kodu} kalite kontrole gönderildi.`,
                  {
                    target: 'kk',
                    title: 'DIP Tamamlandı — Kalite Kontrol Bekliyor',
                    body: `${ozet} — DIP tamamlandı, EWATT Montaj Ekibi kalite kontrolü bekleniyor.`,
                  }
                );
              },
            })}
          >
            <ShieldCheck className="h-4 w-4" /> {aktarimEtiketi}DIP Tamamlandı / Kalite Kontrole Gönder
          </button>
        );
      }
      case 'ewatt_devredildi':
        return (
          <button type="button" className={btnYardimci} disabled>
            <ShieldCheck className="h-4 w-4" /> EWATT Montaj Ekibi — Kalite Kontrol Onayı Bekleniyor
          </button>
        );
      case 'stok_onaylandi':
        return (
          <span
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black ${
              koyu
                ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" /> Kalite Kontrol Tamamlandı — Hazır Kart Stoğuna Alındı
          </span>
        );
      default:
        return <span className={`text-xs font-semibold ${altMetin}`}>Bu paket için atölye adımı yok.</span>;
    }
  };

  const canliRozet = (
    <span className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black tracking-wide ${
      koyu
        ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
    }`}>
      <CircleDot className="h-3 w-3" /> Canlı
    </span>
  );
  const bildirimButonu = (
    <div ref={bildirimRef} className="relative">
      <button
        type="button"
        onClick={() => setBildirimPanel((v) => !v)}
        className={`${btnYardimci} relative`}
        title="Dizgi bildirimleri"
        aria-label={`Bildirimler${okunmamisDizgi > 0 ? `, ${okunmamisDizgi} okunmamış` : ''}`}
        aria-expanded={bildirimPanel}
      >
        <BellRing className="h-4 w-4" />
        <span className="hidden lg:inline">Bildirimler</span>
        {okunmamisDizgi > 0 && (
          <span className={`absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 bg-red-500 px-1 text-[10px] font-black text-white ${koyu ? 'border-slate-900' : 'border-white'}`}>
            {okunmamisDizgi > 99 ? '99+' : okunmamisDizgi}
          </span>
        )}
      </button>

      {bildirimPanel && (
        <div className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[60] max-h-[70dvh] overflow-hidden rounded-2xl border shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(360px,calc(100vw-24px))] ${
          koyu ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
        }`}>
          <div className={`flex items-center justify-between gap-2 border-b px-3 py-2.5 ${
            koyu ? 'border-slate-700 bg-slate-800/60' : 'border-slate-200 bg-slate-50'
          }`}>
            <div className="flex min-w-0 items-center gap-2">
              <Bell className={`h-4 w-4 shrink-0 ${koyu ? 'text-sky-300' : 'text-sky-600'}`} />
              <span className={`truncate text-xs font-black ${metin}`}>Bildirimler</span>
              {okunmamisDizgi > 0 && (
                <span className="shrink-0 rounded-full bg-red-500/20 px-1.5 py-0.5 text-[10px] font-black text-red-400">
                  {okunmamisDizgi} yeni
                </span>
              )}
            </div>
            {okunmamisDizgi > 0 && (
              <button
                type="button"
                onClick={() => markAllRead(bildirimKapsami)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
                  koyu ? 'text-emerald-300 hover:bg-emerald-400/10' : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <CheckCheck className="h-3.5 w-3.5" /> Okundu yap
              </button>
            )}
          </div>

          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 ${
            koyu ? 'border-slate-700' : 'border-slate-200'
          }`}>
            <span className={`min-w-0 flex-1 text-[11px] ${altMetin}`}>
              {izinDurumu || `Push izni: ${getPushPermissionState()}`}
            </span>
            <button
              type="button"
              onClick={() => void bildirimAc()}
              className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                koyu
                  ? 'border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20'
                  : 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
              }`}
            >
              Bildirimleri Aç
            </button>
          </div>

          <div className="max-h-[calc(70vh-112px)] overflow-y-auto sm:max-h-[55vh]">
            {dizgiBildirimleri.length === 0 ? (
              <div className={`px-4 py-8 text-center text-xs ${altMetin}`}>
                Henüz dizgi bildirimi yok. Yeni dizgi paketleri ve DIP talimatları burada görünür.
              </div>
            ) : (
              <div className={`divide-y ${koyu ? 'divide-slate-800' : 'divide-slate-100'}`}>
                {dizgiBildirimleri.map((n) => (
                  <div key={n.id} className={`px-3 py-2.5 ${n.read ? '' : koyu ? 'bg-sky-400/5' : 'bg-sky-50/60'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <span className={`min-w-0 flex-1 text-[11px] font-black leading-snug ${metin}`}>
                        {n.title}
                      </span>
                      <span className={`shrink-0 text-[10px] ${altMetin}`}>
                        {formatDateTimeTR(n.createdAt)}
                      </span>
                    </div>
                    <div className={`mt-0.5 break-words text-[11px] ${altMetin}`}>{n.body}</div>
                    <div className={`mt-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide ${altMetin}`}>
                      <span className={koyu ? 'text-emerald-300' : 'text-emerald-700'}>Dizgi</span>
                      {n.actor && <span>• {n.actor}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
  const yenileButonu = (
    <button type="button" onClick={() => void yukle()} className={btnYardimci} title="Listeyi yenile" disabled={yukleniyor}>
      <RefreshCw className={`h-4 w-4 ${yukleniyor ? 'animate-spin' : ''}`} />
      <span className="hidden lg:inline">Yenile</span>
    </button>
  );

  const istatistikler: {
    anahtar: PortalHizliFiltre;
    label: string;
    value: number;
    alt: string;
    accent: string;
    icon: React.ReactNode;
    iconKoyu: string;
    iconAcik: string;
  }[] = [
    { anahtar: 'araStok', label: 'DIP Ara Stokta Bekleyen', value: ozet.araStoktaBekleyen, alt: '', accent: '#F59E0B', icon: <Layers3 className="h-4 w-4" />, iconKoyu: 'bg-amber-500/15 text-amber-300', iconAcik: 'bg-amber-50 text-amber-600' },
    { anahtar: 'smd', label: "SMD'de Aktif", value: ozet.smdAktif, alt: '', accent: '#0EA5E9', icon: <CircleDot className="h-4 w-4" />, iconKoyu: 'bg-sky-500/15 text-sky-300', iconAcik: 'bg-sky-50 text-sky-600' },
    { anahtar: 'kk', label: 'KK Bekleyen', value: ozet.kkBekleyen, alt: `Aktif DIP'te olan: ${ozet.aktifDip} adet`, accent: '#8B5CF6', icon: <ShieldCheck className="h-4 w-4" />, iconKoyu: 'bg-violet-500/15 text-violet-300', iconAcik: 'bg-violet-50 text-violet-600' },
    { anahtar: 'tamamlandi', label: 'Tamamlanan / Ana Stoğa Alınan', value: ozet.tamamlanan, alt: '', accent: '#10B981', icon: <CheckCircle2 className="h-4 w-4" />, iconKoyu: 'bg-emerald-500/15 text-emerald-300', iconAcik: 'bg-emerald-50 text-emerald-600' },
  ];

  return (
    <div className={`font-sans transition-colors ${
      embedded
        ? koyu ? 'text-slate-100' : 'text-[#2B2B2B]'
        : `min-h-screen ${koyu ? 'bg-[#0B132B] text-slate-100' : 'bg-[#F6F8F6] text-[#3A3A3A]'}`
    }`}>
      {!embedded && (
        <header className={`sticky top-0 z-20 border-b backdrop-blur-xl ${koyu ? 'border-slate-700/70 bg-[#0B132B]/90' : 'border-slate-200 bg-white/90'}`}>
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-3 py-3 sm:px-5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${koyu ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'}`}>
                <img src={EWATT_LOGO_SRC} alt="EWATT" className="h-8 w-auto max-w-[80px] object-contain sm:h-9" />
              </div>
              <div className="min-w-0">
                <div className={`truncate text-[15px] font-black tracking-tight sm:text-lg ${metin}`}>
                  <span>EWATT</span>{' '}
                  <span className="font-black text-[#E30A17]">•</span>{' '}
                  <span>DİZİ</span>{' '}
                  <span className="font-black text-[#2D9CDB]">•</span>{' '}
                  <span>PORTAL</span>
                </div>
                <div className={`truncate text-[10px] font-semibold tracking-wide sm:text-xs ${altMetin}`}>
                  Elektronik Kart Dizgi &amp; Üretim Takip Sistemi
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {canliRozet}
              <button
                type="button"
                onClick={() => setTema((prev) => (prev === 'light' ? 'dark' : 'light'))}
                className={btnYardimci}
                aria-label={koyu ? 'Açık temaya geç' : 'Koyu temaya geç'}
                title={koyu ? 'Açık tema' : 'Koyu tema'}
              >
                {koyu ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span className="hidden lg:inline">{koyu ? 'Açık' : 'Koyu'}</span>
              </button>
              {bildirimButonu}
              {yenileButonu}
            </div>
          </div>
        </header>
      )}

      {embedded && (
        <AtolyeBaslikKarti
          baslik={atolyeBaslikMetni(rolNorm)}
          koyu={koyu}
          metin={metin}
          altMetin={altMetin}
          kart={kart}
          canliRozet={canliRozet}
          bildirimButonu={bildirimButonu}
          yenileButonu={yenileButonu}
          simdi={simdi}
        />
      )}

      <main className="mx-auto max-w-6xl space-y-5 px-3 py-4 sm:px-5 sm:py-6">
        {izinDurumu && (
          <div className={`rounded-xl border px-3 py-2 text-xs font-semibold ${koyu ? 'border-sky-400/30 bg-sky-400/10 text-sky-200' : 'border-sky-200 bg-sky-50 text-sky-800'}`}>
            {izinDurumu}
          </div>
        )}
        {hata && (
          <div className={`flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 ${koyu ? 'border-red-400/40 bg-red-400/10 text-red-200' : ''}`}>
            <AlertCircle className="h-4 w-4 shrink-0" /> {hata}
          </div>
        )}
        {yukleniyor && kayitlar.length === 0 && (
          <div className={`${kart} flex items-center justify-center gap-2 p-8 text-sm ${altMetin}`}>
            <RefreshCw className="h-4 w-4 animate-spin" /> Canlı veriler yükleniyor...
          </div>
        )}

        {/* İki katmanlı özet panelleri: SMD Dizgi ve DIP Dizgi / DIP Ara Stok */}
        <section className="grid gap-4 sm:grid-cols-2">
          {/* 1. Panel — SMD Dizgi Özeti */}
          <section className={`${kart} flex flex-col`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
              <div>
                <h2 className={`text-sm font-black sm:text-base ${metin}`}>SMD Dizgi Özeti</h2>
                <p className={`mt-0.5 text-[11px] ${altMetin}`}>
                  SMD hattındaki işlerin tamamlanma ve adet özeti (sağlam/fire ayrımı dahil).
                </p>
              </div>
              <span className={`rounded-lg px-2 py-1 text-[10px] font-bold tabular-nums ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                {smdOzet.aktifPaketSayisi} aktif paket
              </span>
            </div>
            <div className="px-4 py-4">
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                {/* Sol: dairesel ilerleme halkası */}
                <div className="shrink-0">
                  <DurumHalkasi
                    pct={smdOzet.pct}
                    label="SMD Tamamlanma"
                    tamamlandi={smdOzet.pct >= 100 && smdOzet.toplamTalep > 0}
                    koyu={koyu}
                    accent="text-sky-600"
                  />
                </div>
                {/* Ortada büyük metrik sütunları */}
                <div className="flex-1 min-w-0 grid gap-3 sm:grid-cols-4">
                  <div className="flex flex-col gap-1">
                    <span className={`text-[10px] font-bold ${altMetin}`}>Toplam Talep</span>
                    <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{smdOzet.toplamTalep}</span>
                    <span className="text-[10px] font-semibold text-slate-500">adet</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={`text-[10px] font-bold ${altMetin}`}>Tamamlanan</span>
                    <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{smdOzet.tamamlanan}</span>
                    <span className="text-[10px] font-semibold text-emerald-600">sağlam</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={`text-[10px] font-bold ${altMetin}`}>Devam Eden</span>
                    <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{smdOzet.devamEden}</span>
                    <span className="text-[10px] font-semibold text-sky-600">adet</span>
                  </div>
                  {smdOzet.fire > 0 && (
                    <div className="flex flex-col gap-1">
                      <span className={`text-[10px] font-bold ${altMetin}`}>Fire / Arızalı</span>
                      <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{smdOzet.fire}</span>
                      <span className="text-[10px] font-semibold text-rose-600">adet</span>
                    </div>
                  )}
                </div>
                {/* Sağ: durum kutusu */}
                <div className="shrink-0 sm:shrink-0 mt-4 sm:mt-0">
                  <div className={`rounded-xl border p-3 ${koyu ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
                    <div className={`text-[10px] font-bold uppercase tracking-wide ${altMetin}`}>Durum</div>
                    <div className={`mt-1 text-sm font-black leading-snug ${metin}`}>
                      {smdOzet.aktifPaketSayisi === 0
                        ? "SMD Üretimi Tamamlandı / Tüm aktif kartlar DIP Ara Stoğu'na aktarıldı"
                        : `${smdOzet.aktifPaketSayisi} adet paket işlemde`}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Panel — DIP Dizgi & DIP Ara Stok Özeti */}
          <section className={`${kart} flex flex-col`}>
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
              <div>
                <h2 className={`text-sm font-black sm:text-base ${metin}`}>DIP Dizgi & DIP Ara Stok Özeti</h2>
                <p className={`mt-0.5 text-[11px] ${altMetin}`}>
                  DIP dizgi işleri ve DIP ara stok bakiyesi (bilgi amaçlı, SMD kullanıcısı da görür).
                </p>
              </div>
              <span className={`rounded-lg px-2 py-1 text-[10px] font-bold tabular-nums ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                {dipOzet.araStok} adet bakiye
              </span>
            </div>
            <div className="px-4 py-4">
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                {/* Sol: dairesel ilerleme halkası */}
                <div className="shrink-0">
                  <DurumHalkasi
                    pct={dipOzet.pct}
                    label="DIP Tamamlanma"
                    tamamlandi={dipOzet.pct >= 100 && dipOzet.toplamTalep > 0}
                    koyu={koyu}
                    accent="text-emerald-600"
                  />
                </div>
                {/* Ortada büyük metrik sütunları */}
                <div className="flex-1 min-w-0 grid gap-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <span className={`text-[10px] font-bold ${altMetin}`}>Toplam Talep</span>
                    <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{dipOzet.toplamTalep}</span>
                    <span className="text-[10px] font-semibold text-slate-500">adet</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={`text-[10px] font-bold ${altMetin}`}>İşlemde</span>
                    <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{dipOzet.islemde}</span>
                    <span className="text-[10px] font-semibold text-amber-600">aktif aktarım</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={`text-[10px] font-bold ${altMetin}`}>Ara Stok</span>
                    <span className={`text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{dipOzet.araStok}</span>
                    <span className="text-[10px] font-semibold text-amber-600">bakiye</span>
                  </div>
                </div>
                {/* Sağ: DIP Üretim Detayları ilerleme çubuğu */}
                <div className="shrink-0 sm:shrink-0 mt-4 sm:mt-0 w-full sm:w-64">
                  <div className={`rounded-xl border p-3 ${koyu ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
                    <div className={`text-[10px] font-bold uppercase tracking-wide ${altMetin}`}>DIP Üretim Detayları</div>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-bold">
                      <span className={metin}>{dipOzet.tamamlanan} / {dipOzet.toplamTalep}</span>
                      <span className={metin}>{dipOzet.toplamTalep > 0 ? `${dipOzet.pct}%` : '—'}</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200/60">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.min(100, dipOzet.pct)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </section>

        <section aria-label="DIP Ara Stok & Süreç Özeti" className={`grid grid-cols-2 gap-3 ${portalModu === 'full' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
          {istatistikler.filter((k) => {
            if (portalModu === 'smd') return ['smd', 'tamamlandi'].includes(k.anahtar);
            if (portalModu === 'dip') return ['dip', 'kk', 'araStok'].includes(k.anahtar);
            return true;
          }).map((kutu) => {
            const secili = hizliFiltre === kutu.anahtar;
            return (
              <button
                key={kutu.label}
                type="button"
                aria-pressed={secili}
                title={`${kutu.label} kayıtlarını göster`}
                onClick={() => hizliFiltreDegistir(kutu.anahtar)}
                className={`${kart} relative min-w-0 overflow-hidden p-4 text-left cursor-pointer transition-all ${
                  secili
                    ? koyu
                      ? 'ring-2 ring-emerald-400/70 bg-emerald-400/10'
                      : 'ring-2 ring-emerald-600/70 bg-emerald-50'
                    : koyu
                      ? 'hover:border-emerald-400/50'
                      : 'hover:border-emerald-500/50'
                }`}
              >
                <div className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: kutu.accent }} />
                <div className="flex items-start justify-between gap-2">
                  <div className={`text-[10px] font-bold leading-tight sm:text-xs ${altMetin}`}>{kutu.label}</div>
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${koyu ? kutu.iconKoyu : kutu.iconAcik}`}>
                    {kutu.icon}
                  </span>
                </div>
                <div className={`mt-3 text-3xl font-black tabular-nums sm:text-4xl ${metin}`}>{kutu.value}</div>
                <div className={`mt-0.5 text-[10px] font-semibold ${altMetin}`}>adet</div>
                {kutu.alt && (
                  <div className={`mt-1 text-[10px] font-bold ${altMetin}`}>{kutu.alt}</div>
                )}
                {secili && (
                  <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-black ${koyu ? 'bg-emerald-400/15 text-emerald-300' : 'bg-emerald-100 text-emerald-700'}`}>
                    Seçili filtre
                  </span>
                )}
              </button>
            );
          })}
        </section>

        {hizliFiltre !== 'hepsi' && (
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${koyu ? 'border-emerald-400/30 bg-emerald-400/10' : 'border-emerald-200 bg-emerald-50'}`}>
            <span className={`text-[11px] font-bold ${altMetin}`}>
              Hızlı filtre: <b className={koyu ? 'text-emerald-300' : 'text-emerald-700'}>{PORTAL_FILTRE_ETIKET[hizliFiltre]}</b>
            </span>
            <button
              type="button"
              onClick={() => {
                setHizliFiltre('hepsi');
                setArama('');
              }}
              className={btnYardimci}
            >
              <X className="h-3.5 w-3.5" /> Tümünü Göster
            </button>
          </div>
        )}

        {/* Tek kompakt arama kutusu: tüm listeleri birlikte süzer. */}
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${koyu ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-white'}`}>
          <span className={`min-w-0 truncate text-[11px] font-bold ${altMetin}`}>
            {hizliFiltre === 'hepsi'
              ? 'Canlı liste'
              : PORTAL_FILTRE_ETIKET[hizliFiltre]}{' '}
            <span className="tabular-nums">
              ({hizliFiltre === 'hepsi' ? paketler.length + araStoklar.length : filtreKayitlar.length})
            </span>
          </span>
          <PortalArama value={arama} onChange={setArama} koyu={koyu} />
        </div>

        {hizliFiltre === 'hepsi' && (
        <>
        {/* AKTİF İŞLER — en üstte (SMD kullanıcısı sadece kendi SMD butonlarını görür) */}
        <section className={kart}>
          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>
                {portalModu === 'dip' ? 'DIP Dizgi İşleri' : portalModu === 'smd' ? 'SMD Aktif İşler' : 'Aktif Dizgi Paketleri'}
              </h2>
              <p className={`mt-0.5 text-[11px] ${altMetin}`}>SMD ve DIP adımları canlı olarak yansır.</p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold tabular-nums ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {paketler.length} paket
            </span>
          </div>
          {paketler.length === 0 ? (
            <p className={`px-4 py-8 text-center text-xs ${altMetin}`}>Aktif dizgi paketi yok.</p>
          ) : (
            <div className={`divide-y ${koyu ? 'divide-slate-700/70' : 'divide-slate-200'}`}>
              {paketler.map((p) => {
                const anahtar = p.id;
                return (
                  <article
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setDetayTarget({ tur: 'paket', id: p.id })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setDetayTarget({ tur: 'paket', id: p.id });
                      }
                    }}
                    className="min-w-0 cursor-pointer p-4 transition-colors hover:bg-slate-500/5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`font-mono tabular-nums text-xs font-black sm:text-sm ${koyu ? 'text-sky-300' : 'text-sky-700'}`}>
                            {p.takip_kodu || '—'}
                          </span>
                          <KisaDurumRozeti durum={p.durum} koyu={koyu} />
                          <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${koyu ? 'text-emerald-300' : 'text-emerald-700'}`}>
                            Detay <ChevronRight className="h-3 w-3" />
                          </span>
                        </div>
                        <div className={`mt-1.5 truncate text-sm font-bold ${metin}`} title={p.part_ad}>
                          {p.part_ad}
                        </div>
                        <div className={`mt-1 flex flex-wrap items-center gap-2 text-[11px] ${altMetin}`}>
                          {p.part_kod && (
                            <span className={`rounded-md border px-1.5 py-0.5 font-mono tabular-nums text-[10px] font-bold ${
                              koyu ? 'border-slate-600 bg-slate-800 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-600'
                            }`}>
                              {p.part_kod}
                            </span>
                          )}
                          <span className="font-semibold tabular-nums">{p.adet} adet</span>
                          <span>· {dizgiFirmaAdi(p.firma_sorumlu)}</span>
                          {p.updated_at && <span className="tabular-nums">· {formatDateTime(p.updated_at)}</span>}
                        </div>
                      </div>
                    </div>

                    <PortalAdimKutulari durum={p.durum} koyu={koyu} />

                    <div className="mt-4 flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                      {portalAksiyonAlani(p)}
                      <button
                        type="button"
                        className={btnYardimci}
                        title="Kart etiketini yazdır"
                        onClick={() => etiketYazdir('paket', p.id)}
                      >
                        <Printer className="h-4 w-4" /> Etiket
                      </button>
                      <input
                        type="text"
                        value={notlar[anahtar] || ''}
                        onChange={(e) => setNotlar((prev) => ({ ...prev, [anahtar]: e.target.value }))}
                        placeholder="Opsiyonel not"
                        className={`min-h-[44px] min-w-0 flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${
                          koyu
                            ? 'border-slate-600 bg-slate-800 text-slate-100 placeholder:text-slate-500'
                            : 'border-slate-300 bg-white text-slate-700 placeholder:text-slate-400'
                        }`}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* TAMAMLANAN — DIP Ara Stoğuna Aktarılanlar ✓ (SMD'si tamamlanmış TÜM paketler) */}
        <section className={kart}>
          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>DIP Ara Stoğuna Aktarılanlar ✓</h2>
              <p className={`mt-0.5 text-[11px] ${altMetin}`}>
                SMD'si tamamlanmış tüm paketler (ara stokta, DIP'de, KK'de ve stoğa alınanlar) güncel durum rozetiyle listelenir.
              </p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold tabular-nums ${koyu ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'}`}>
              {tamamlananPaketler.length} paket
            </span>
          </div>
          {tamamlananPaketler.length === 0 ? (
            <p className={`px-4 py-8 text-center text-xs ${altMetin}`}>Henüz tamamlanmış / DIP'e aktarılmış iş yok.</p>
          ) : (
            <div className="divide-y divide-slate-700/20">
              {tamamlananPaketler.map((p) => {
                const sag = p.smd_saglam_adet ?? p.saglam_adet;
                const fire = Number(p.smd_fire_adet || 0);
                const parcaKoduSatiri = p.part_kod?.trim() ? ` · ${p.part_kod}` : '';
                return (
                  <div key={p.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${koyu ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}`}>
                    <div className="min-w-0">
                      <div className={`text-xs font-black ${metin}`}>
                        {p.takip_kodu || '-'} <span className={`font-semibold ${altMetin}`}>· {p.part_ad}{parcaKoduSatiri}</span>
                      </div>
                      <div className={`mt-0.5 text-[11px] ${altMetin}`}>
                        {fire > 0
                          ? `${p.adet} adet → ${sag ?? (p.adet - fire)} sağlam, ${fire} arızalı/fire`
                          : `${p.adet} adet → tamamlandı`}
                      </div>
                    </div>
                    <KisaDurumRozeti durum={p.durum} koyu={koyu} />
                    <span className={`text-[10px] font-bold ${altMetin}`} title={formatDateTime(p.updated_at || p.created_at || '')}>
                      {formatDateTime(p.updated_at || p.created_at || '')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* DIP Ara Stok Bakiyeleri — salt-okunur bilgi amaçlı (SMD kullanıcısı da görür) */}
        <section className={kart}>
          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>DIP Ara Stoktaki Kart Bakiyeleri</h2>
              <p className={`mt-0.5 text-[11px] ${altMetin}`}>SMD tamamlanan kartlar DIP dizgisi için hazır bekler.</p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold tabular-nums ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {araStoklar.length} kart
            </span>
          </div>
          {araStoklar.length === 0 ? (
            <p className={`px-4 py-8 text-center text-xs ${altMetin}`}>Şu anda bekleyen DIP ara stok bakiyesi yok.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {araStoklar.map((row) => (
                <div
                  key={row.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDetayTarget({ tur: 'araStok', id: row.id })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setDetayTarget({ tur: 'araStok', id: row.id });
                    }
                  }}
                  className={`cursor-pointer rounded-xl border p-4 transition-colors hover:border-emerald-400/50 ${koyu ? 'border-slate-700 bg-slate-800/50 hover:bg-slate-800' : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className={`text-[10px] font-black uppercase tracking-wide ${altMetin}`}>
                        Tam Model / Kart İsmi
                      </div>
                      <div
                        className={`mt-0.5 break-words text-sm font-black leading-snug ${metin}`}
                        title={row.part_ad || 'Parça'}
                      >
                        {row.part_ad?.trim() || 'Parça'}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className={`text-[10px] font-bold ${altMetin}`}>Kart Kodu:</span>
                        {row.part_kod?.trim() ? (
                          <span className={`inline-flex max-w-full break-all rounded-md border px-1.5 py-0.5 font-mono tabular-nums text-[10px] font-bold ${
                            koyu ? 'border-amber-400/30 bg-amber-400/10 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-700'
                          }`}>
                            {row.part_kod}
                          </span>
                        ) : (
                          <span className={`font-mono text-[10px] font-bold ${altMetin}`}>—</span>
                        )}
                      </div>
                      <div className="mt-1.5">
                        <KisaDurumRozeti durum="smd_ara_stokta" koyu={koyu} />
                      </div>
                    </div>
                    <div className={`shrink-0 rounded-xl border px-3 py-2 text-right ${
                      koyu ? 'border-amber-400/30 bg-amber-400/10' : 'border-amber-200 bg-amber-50'
                    }`}>
                      <div className={`text-[10px] font-black uppercase tracking-wide ${altMetin}`}>Kalan Adet</div>
                      <div className="mt-0.5 text-xl font-black tabular-nums text-amber-500">{row.adet}</div>
                      <div className={`text-[10px] font-bold ${altMetin}`}>adet</div>
                    </div>
                  </div>
                  <div className={`mt-3 h-1.5 overflow-hidden rounded-full ${koyu ? 'bg-slate-700' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${Math.min(100, (Number(row.adet) / enYuksekAraStok) * 100)}%` }}
                    />
                  </div>
                  <div className={`mt-2 flex items-center justify-between gap-2 text-[10px] ${altMetin}`}>
                    <span className="min-w-0 truncate" title={row.takip_kodu || ''}>
                      Son SMD paketi: <span className="font-semibold tabular-nums">{row.takip_kodu || '—'}</span>
                    </span>
                    <span className={`inline-flex shrink-0 items-center gap-0.5 font-bold ${koyu ? 'text-emerald-300' : 'text-emerald-700'}`}>
                      Detay <ChevronRight className="h-3 w-3" />
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        </>
        )}

        {hizliFiltre !== 'hepsi' && (
          <section className={kart}>
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>{PORTAL_FILTRE_ETIKET[hizliFiltre]}</h2>
              <span className={`rounded-lg px-2 py-1 text-[10px] font-bold tabular-nums ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                {filtreKayitlar.length} kayıt
              </span>
            </div>
            {filtreKayitlar.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className={`text-xs ${altMetin}`}>Bu filtrede kayıt yok.</p>
                <button
                  type="button"
                  onClick={() => { setHizliFiltre('hepsi'); setArama(''); }}
                  className={`mt-2 ${btnYardimci}`}
                >
                  <X className="h-3.5 w-3.5" /> Tümünü Göster
                </button>
              </div>
            ) : (
              <div className={`divide-y ${koyu ? 'divide-slate-700/70' : 'divide-slate-200'}`}>
                {filtreKayitlar.map((kayit) => (
                  <div
                    key={kayit.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setDetayTarget({ tur: kayit.kayit_turu === 'ara_stok' ? 'araStok' : 'paket', id: kayit.id })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setDetayTarget({ tur: kayit.kayit_turu === 'ara_stok' ? 'araStok' : 'paket', id: kayit.id });
                      }
                    }}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4 transition-colors hover:bg-slate-500/5"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-mono tabular-nums text-xs font-black ${koyu ? 'text-sky-300' : 'text-sky-700'}`}>
                          {kayit.takip_kodu || '—'}
                        </span>
                        <KisaDurumRozeti durum={kayit.durum} koyu={koyu} />
                      </div>
                      <div className={`truncate text-sm font-bold ${metin}`} title={kayit.part_ad}>{kayit.part_ad}</div>
                      <div className={`flex flex-wrap items-center gap-2 text-[11px] ${altMetin}`}>
                        {kayit.part_kod && <span className="font-mono tabular-nums">{kayit.part_kod}</span>}
                        <span className="font-bold tabular-nums">{kayit.adet} adet</span>
                        {kayit.updated_at && <span className="tabular-nums">· {formatDateTime(kayit.updated_at)}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2" onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        className={btnYardimci}
                        title="Kart etiketini yazdır"
                        onClick={() => etiketYazdir(kayit.kayit_turu === 'ara_stok' ? 'araStok' : 'paket', kayit.id)}
                      >
                        <Printer className="h-3.5 w-3.5" /> Etiket
                      </button>
                      <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${koyu ? 'text-emerald-300' : 'text-emerald-700'}`}>
                        Detay <ChevronRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <footer className={`pb-4 text-center text-[11px] font-semibold ${altMetin}`}>
          EWATT Elektronik Üretim Sistemleri • Canlı Süreç Portalı
        </footer>
      </main>

      <style>{`
        @keyframes portalCekmeceGiris {
          from { transform: translateX(100%); opacity: 0.7; }
          to { transform: translateX(0); opacity: 1; }
        }
        .portal-cekmece { animation: portalCekmeceGiris 0.22s ease-out; }
        @media print {
          body * { visibility: hidden !important; }
          #dizgi-portal-etiket, #dizgi-portal-etiket * { visibility: visible !important; }
          #dizgi-portal-etiket { position: absolute; top: 0; left: 0; width: 100%; }
        }
      `}</style>

      {detayKayit && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Kart detayı">
          <button
            type="button"
            aria-label="Detayı kapat"
            onClick={() => setDetayTarget(null)}
            className="absolute inset-0 h-full w-full cursor-default bg-black/60 backdrop-blur-sm"
          />
          <aside className={`portal-cekmece absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col overflow-hidden rounded-l-2xl rounded-r-none border-l shadow-2xl ${koyu ? 'border-slate-700 bg-[#0B132B]' : 'border-slate-200 bg-white'}`}>
            <div className={`flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3 ${koyu ? 'border-slate-700' : 'border-slate-200'}`}>
              <div className="min-w-0">
                <h3 className={`text-sm font-black ${metin}`}>
                  {detayKayit.kayit_turu === 'ara_stok' ? 'DIP Ara Stok Detayı' : 'Dizgi Paketi Detayı'}
                </h3>
                <p className={`mt-0.5 font-mono tabular-nums text-[11px] ${koyu ? 'text-sky-300' : 'text-sky-700'}`}>
                  {detayKayit.takip_kodu || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetayTarget(null)}
                aria-label="Kapat"
                className={`rounded-lg border p-1.5 ${koyu ? 'border-slate-600 text-slate-300' : 'border-slate-300 text-slate-600'}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <section className={`rounded-xl border p-3 ${koyu ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
                <div className={`text-[11px] font-black ${koyu ? 'text-emerald-300' : 'text-emerald-700'}`}>Kart / Parti Özeti</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <b className={`break-words text-sm ${metin}`}>{detayKayit.part_ad}</b>
                  <KisaDurumRozeti durum={detayKayit.durum} koyu={koyu} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className={altMetin}>Kart Kodu</div>
                    <div className={`mt-0.5 break-all font-mono tabular-nums font-bold ${metin}`}>{detayKayit.part_kod || '—'}</div>
                  </div>
                  <div>
                    <div className={altMetin}>Adet</div>
                    <div className={`mt-0.5 font-mono text-base font-black tabular-nums ${metin}`}>{detayKayit.adet}</div>
                  </div>
                  <div>
                    <div className={altMetin}>Sorumlu</div>
                    <div className={`mt-0.5 break-words font-bold ${metin}`}>{dizgiFirmaAdi(detayKayit.firma_sorumlu)}</div>
                  </div>
                  <div>
                    <div className={altMetin}>Güncelleme</div>
                    <div className={`mt-0.5 font-mono tabular-nums ${metin}`}>{formatDateTime(detayKayit.updated_at || detayKayit.created_at)}</div>
                  </div>
                </div>
              </section>

              <section>
                <h4 className={`mb-2 text-[11px] font-black ${metin}`}>Adım Zaman Çizelgesi</h4>
                {detayZamanCizelgesi.length > 0 ? (
                  <ol className={`space-y-2 border-l pl-3 ${koyu ? 'border-emerald-400/40' : 'border-emerald-500/40'}`}>
                    {detayZamanCizelgesi.map((adim) => (
                      <li key={adim.id} className="relative">
                        <span className={`absolute -left-[17px] top-1.5 h-2 w-2 rounded-full ${koyu ? 'bg-emerald-400' : 'bg-emerald-500'}`} />
                        <div className={`text-[11px] font-bold ${metin}`}>{dizgiDurumLabel(adim.durum || '')}</div>
                        <div className={`font-mono text-[10px] tabular-nums ${altMetin}`}>
                          {formatDateTime(adim.updated_at || adim.created_at)}
                          {adim.firma_sorumlu ? ` · ${dizgiFirmaAdi(adim.firma_sorumlu)}` : ''}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={`text-[11px] ${altMetin}`}>Bu kayıt için adım geçmişi yok.</p>
                )}
              </section>

              <section>
                <h4 className={`mb-2 text-[11px] font-black ${metin}`}>Ara Stok Hareket Geçmişi</h4>
                {detayHareketler.length > 0 ? (
                  <div className="space-y-1.5">
                    {detayHareketler.slice(0, 20).map((hareket) => (
                      <div key={hareket.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-[10px] ${koyu ? 'border-slate-700 bg-slate-800/40' : 'border-slate-200 bg-slate-50'}`}>
                        <span className={`font-mono tabular-nums ${altMetin}`}>{formatDateTime(hareket.updated_at || hareket.created_at)}</span>
                        <span className={`font-bold ${metin}`}>DIP Ara Stok · {hareket.takip_kodu || '—'}</span>
                        <span className="font-mono font-black tabular-nums text-amber-500">{hareket.adet} adet</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={`text-[11px] ${altMetin}`}>Bu kart için ara stok hareketi yok.</p>
                )}
              </section>
            </div>

            <div className={`shrink-0 space-y-2 border-t p-3 ${koyu ? 'border-slate-700' : 'border-slate-200'}`}>
              {detayKayit.kayit_turu === 'paket' && (
                <PortalAdimKutulari durum={detayKayit.durum} koyu={koyu} />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={btnYardimci} onClick={() => etiketYazdir(detayKayit.kayit_turu === 'ara_stok' ? 'araStok' : 'paket', detayKayit.id)}>
                  <Printer className="h-3.5 w-3.5" /> Etiket Yazdır
                </button>
                {detayKayit.kayit_turu === 'paket' && portalAksiyonAlani(detayKayit)}
                {detayKayit.kayit_turu === 'ara_stok' && (
                  <span className={`self-center text-[10px] ${altMetin}`}>
                    Bu kayıt DIP ara stok bakiyesidir; işlem Kart Dizgi ekranından yapılır.
                  </span>
                )}
              </div>
              {detayKayit.kayit_turu === 'paket' && (
                <input
                  type="text"
                  value={notlar[detayKayit.id] || ''}
                  onChange={(e) => setNotlar((prev) => ({ ...prev, [detayKayit.id]: e.target.value }))}
                  placeholder="Opsiyonel not"
                  className={`min-h-[44px] w-full min-w-0 rounded-xl border px-3 py-2 text-xs outline-none ${
                    koyu
                      ? 'border-slate-600 bg-slate-800 text-slate-100 placeholder:text-slate-500'
                      : 'border-slate-300 bg-white text-slate-700 placeholder:text-slate-400'
                  }`}
                />
              )}
            </div>
          </aside>
        </div>
      )}

      <div id="dizgi-portal-etiket" className="hidden print:block">
        {etiketKayit && (
          <div className="mx-auto w-[380px] border-2 border-black p-5 text-black">
            <div className="text-[11px] font-black tracking-[0.2em]">EWATT • DİZİ PORTAL KART ETİKETİ</div>
            <div className="mt-2 text-2xl font-black tabular-nums">{etiketKayit.takip_kodu || '—'}</div>
            <div className="mt-1 text-sm font-bold">{etiketKayit.part_ad}</div>
            <div className="mt-3 flex justify-between text-sm">
              <span>Kod: {etiketKayit.part_kod || '—'}</span>
              <span>Adet: {etiketKayit.adet}</span>
            </div>
            <div className="mt-2 text-xs">Sorumlu: {dizgiFirmaAdi(etiketKayit.firma_sorumlu)}</div>
            <div className="mt-4 border-t border-dashed border-black pt-2 text-center font-mono text-lg tracking-[0.25em]">
              {etiketKayit.takip_kodu || '—'}
            </div>
          </div>
        )}
      </div>

      {onayTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label={onayTarget.baslik}
        >
          <button
            type="button"
            aria-label="Vazgeç"
            onClick={() => setOnayTarget(null)}
            className="absolute inset-0 h-full w-full cursor-default bg-black/60 backdrop-blur-sm"
          />
          <div
            className={`relative w-full max-w-sm rounded-2xl border p-4 shadow-2xl ${
              koyu ? 'border-slate-700 bg-[#0B132B]' : 'border-slate-200 bg-white'
            }`}
          >
            <h3 className={`text-sm font-black ${metin}`}>{onayTarget.baslik}</h3>
            <p className={`mt-2 text-xs leading-relaxed ${altMetin}`}>{onayTarget.aciklama}</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className={btnYardimci} onClick={() => setOnayTarget(null)}>
                Vazgeç
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => {
                  const onayla = onayTarget.onayla;
                  setOnayTarget(null);
                  onayla();
                }}
              >
                <ShieldCheck className="h-4 w-4" /> Kalite Kontrole Gönder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
