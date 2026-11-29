/**
 * Elektronik Kart Dizgi & DIP Ara Stok ekranı.
 *
 * `role === 'dizgi'` hesapları uygulama içinde yalnızca bu ekranı görür.
 * Yalnızca dizgi iş paketleri ve DIP ara stok bakiyeleri okunur; SMD/DIP adımları
 * ilerletilebilir. Yeni paket, silme ve QC onayı bu ekranda bulunmaz.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  CircleDot,
  Layers3,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Truck,
  Zap,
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
  onAppNotificationsChange,
  setNotificationAudience,
  startNotificationSync,
} from '../lib/appNotifications';
import { formatDateTimeTR } from '../utils/dateFormat';
import { testBildirimGonder } from '../../utils/bildirim';
import { formatDateTime } from './ui';
import {
  dizgiAsamaSirasi,
  dizgiDurumLabel,
  dizgiFirmaAdi,
  dizgiOzetHesapla,
  dizgiPortalAktifMi,
  dizgiSonrakiAdim,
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
const PORTAL_ADIMLAR = [
  'gonderildi',
  'smd_teslim_alindi',
  'smd_diziliyor',
  'dip_devredildi',
  'dip_diziliyor',
  'ewatt_devredildi',
] as const;
const ADIM_DOLU_RENK = [
  'bg-sky-500',
  'bg-sky-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-violet-500',
  'bg-emerald-500',
];

function temaBaslat(): Tema {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function durumRengi(durum: string | null | undefined, koyu: boolean): string {
  if (durum === 'dip_devredildi' || durum === 'dip_diziliyor') {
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

export const DizgiPortalPage: React.FC<DizgiPortalPageProps> = ({ embedded = false, theme, user }) => {
  const [tema, setTema] = useState<Tema>(() => theme || temaBaslat());
  const [kayitlar, setKayitlar] = useState<DizgiPortalKayit[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [islemYapiliyor, setIslemYapiliyor] = useState<string | null>(null);
  const [notlar, setNotlar] = useState<Record<string, string>>({});
  const [izinDurumu, setIzinDurumu] = useState('');
  const [bildirimPanel, setBildirimPanel] = useState(false);
  const [bildirimVersion, setBildirimVersion] = useState(0);
  const [testDurum, setTestDurum] = useState('');
  const [testGonderiliyor, setTestGonderiliyor] = useState(false);
  const ilkYuklemeRef = useRef(true);
  const bilinenIdRef = useRef<Set<string>>(new Set());
  const bildirimRef = useRef<HTMLDivElement>(null);

  const koyu = tema === 'dark';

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
    setNotificationAudience('dizgi');
    const off = onAppNotificationsChange(() => setBildirimVersion((v) => v + 1));
    const stop = startNotificationSync();
    return () => {
      off();
      stop();
    };
  }, []);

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

  // Supabase Realtime: yeni iş paketi / DIP talimatı anında düşer ve uyarı verir.
  useEffect(() => {
    const durdur = aboneDizgiPortal((kayit, eventType) => {
      if (eventType === 'INSERT' && !bilinenIdRef.current.has(kayit.id)) {
        const yeni = kayit.kayit_turu === 'ara_stok'
          ? `DIP Ara Stoğa yeni bakiye: ${kayit.part_ad} · ${kayit.adet} adet`
          : `${kayit.takip_kodu || 'Yeni iş'} · ${kayit.adet} adet · ${dizgiDurumLabel(kayit.durum || '')}`;
        const baslik = 'EWATT | STK • MFG • SRV — Dizgi Atölyesi — Yeni Talimat';
        uyar(baslik, yeni);
        // Ses + tarayıcı uyarısının yanında tek bildirim geçmişine de yazılır.
        addLocalAppNotification({
          type: 'order',
          category: 'dizgi',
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

  const paketler = useMemo(
    () => kayitlar.filter((k) => k.kayit_turu === 'paket' && dizgiPortalAktifMi(k.durum)),
    [kayitlar]
  );
  const araStoklar = useMemo(
    () => kayitlar.filter((k) => k.kayit_turu === 'ara_stok' && Number(k.adet) > 0),
    [kayitlar]
  );
  const enYuksekAraStok = useMemo(
    () => Math.max(1, ...araStoklar.map((k) => Number(k.adet || 0))),
    [araStoklar]
  );

  // Yönetim paneliyle aynı net özet; portal beslemesinde paket ve ara stok
  // satırları birlikte geldiği için tek çağrı yeterlidir.
  const ozet = useMemo(() => dizgiOzetHesapla(kayitlar), [kayitlar]);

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

  const calistir = async (id: string, islem: () => Promise<unknown>, mesaj: string) => {
    setIslemYapiliyor(id);
    setHata(null);
    try {
      await islem();
      await yukle(true);
      uyar('EWATT | STK • MFG • SRV — Dizgi Atölyesi', mesaj);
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
        role: 'dizgi',
        email: user?.email || '',
        fullName: user?.fullName || 'Dizgi Atölyesi',
        isFounder: false,
        approvalStatus: user?.approvalStatus || 'approved',
      });
      setIzinDurumu('Bildirimler açık. Yalnızca dizgi talimatlarında uyarı alacaksınız.');
    } else {
      setIzinDurumu(`Bildirim izni: ${getPushPermissionState()}`);
    }
  };

  /** Dizgi cihazlarına gerçek test push'ı gönderir ve sunucu yanıtını gösterir. */
  const handleTestBildirim = async () => {
    if (testGonderiliyor) return;
    setTestGonderiliyor(true);
    setTestDurum('Gönderiliyor…');
    const result = await testBildirimGonder('dizgi');
    setTestDurum(
      result.ok
        ? `Gönderildi${typeof result.recipients === 'number' ? ` · ${result.recipients} alıcı` : ''}. Cihazınıza düşmelidir.`
        : `Hata: ${result.error || 'bilinmeyen hata'}`
    );
    setTestGonderiliyor(false);
  };

  const dizgiBildirimleri = useMemo(() => {
    void bildirimVersion;
    return getAppNotifications('dizgi').slice(0, 20);
  }, [bildirimVersion]);
  const okunmamisDizgi = useMemo(() => {
    void bildirimVersion;
    return getUnreadCount('dizgi');
  }, [bildirimVersion]);

  const notunuAl = (id: string) => (notlar[id] || '').trim() || null;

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
                onClick={() => markAllRead('dizgi')}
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
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleTestBildirim()}
                disabled={testGonderiliyor}
                title="Dizgi cihazlarına test bildirimi gönder"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold disabled:opacity-50 ${
                  koyu
                    ? 'border-sky-400/40 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20'
                    : 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
                }`}
              >
                <Zap className="h-3.5 w-3.5" /> {testGonderiliyor ? 'Gönderiliyor…' : 'Test Bildirimi'}
              </button>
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
          </div>

          {testDurum && (
            <div className={`border-b px-3 py-1.5 text-[11px] ${koyu ? 'border-slate-700 text-emerald-300' : 'border-slate-200 text-emerald-700'}`}>
              {testDurum}
            </div>
          )}

          <div className="max-h-[calc(70vh-112px)] overflow-y-auto sm:max-h-[55vh]">
            {dizgiBildirimleri.length === 0 ? (
              <div className={`px-4 py-8 text-center text-xs ${altMetin}`}>
                Henüz dizgi bildirimi yok. Yeni iş paketleri ve DIP talimatları burada görünür.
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

  const istatistikler = [
    { label: 'DIP Ara Stokta Bekleyen', value: ozet.araStoktaBekleyen, alt: '', accent: '#F59E0B', icon: <Layers3 className="h-4 w-4" />, iconKoyu: 'bg-amber-500/15 text-amber-300', iconAcik: 'bg-amber-50 text-amber-600' },
    { label: "SMD'de Aktif", value: ozet.smdAktif, alt: '', accent: '#0EA5E9', icon: <CircleDot className="h-4 w-4" />, iconKoyu: 'bg-sky-500/15 text-sky-300', iconAcik: 'bg-sky-50 text-sky-600' },
    { label: 'KK (Kalite Kontrol) Bekleyen', value: ozet.kkBekleyen, alt: `Aktif DIP'te olan: ${ozet.aktifDip} adet`, accent: '#8B5CF6', icon: <ShieldCheck className="h-4 w-4" />, iconKoyu: 'bg-violet-500/15 text-violet-300', iconAcik: 'bg-violet-50 text-violet-600' },
    { label: 'Tamamlanan / Ana Stoğa Alınan', value: ozet.tamamlanan, alt: '', accent: '#10B981', icon: <CheckCircle2 className="h-4 w-4" />, iconKoyu: 'bg-emerald-500/15 text-emerald-300', iconAcik: 'bg-emerald-50 text-emerald-600' },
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className={`truncate text-lg font-black tracking-tight sm:text-2xl ${metin}`}>
              Elektronik Kart Dizgi &amp; DIP Ara Stok
            </h1>
            <p className={`mt-0.5 text-xs ${altMetin}`}>
              SMD/DIP adımları ve DIP ara stok bakiyeleri canlı olarak yansır.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canliRozet}
            {bildirimButonu}
            {yenileButonu}
          </div>
        </div>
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

        <section aria-label="DIP Ara Stok & Süreç Özeti" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {istatistikler.map((kutu) => (
            <div key={kutu.label} className={`${kart} relative min-w-0 overflow-hidden p-4`}>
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
            </div>
          ))}
        </section>

        <section className={kart}>
          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>DIP Ara Stoktaki Bekleyen Kart Bakiyeleri</h2>
              <p className={`mt-0.5 text-[11px] ${altMetin}`}>SMD tamamlanan kartlar DIP dizgisi için hazır bekler.</p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {araStoklar.length} kart
            </span>
          </div>
          {araStoklar.length === 0 ? (
            <p className={`px-4 py-8 text-center text-xs ${altMetin}`}>Şu anda bekleyen DIP ara stok bakiyesi yok.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {araStoklar.map((row) => (
                <div key={row.id} className={`rounded-xl border p-4 ${koyu ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50/70'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={`truncate text-sm font-bold ${metin}`} title={row.part_ad}>{row.part_ad}</div>
                      {row.part_kod && (
                        <span className={`mt-1.5 inline-flex max-w-full truncate rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          koyu ? 'border-amber-400/30 bg-amber-400/10 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-700'
                        }`}>
                          {row.part_kod}
                        </span>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xl font-black tabular-nums text-amber-500">{row.adet}</div>
                      <div className={`text-[10px] ${altMetin}`}>adet</div>
                    </div>
                  </div>
                  <div className={`mt-3 h-1.5 overflow-hidden rounded-full ${koyu ? 'bg-slate-700' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${Math.min(100, (Number(row.adet) / enYuksekAraStok) * 100)}%` }}
                    />
                  </div>
                  <div className={`mt-2 truncate text-[10px] ${altMetin}`} title={row.takip_kodu || ''}>
                    Son SMD paketi: <span className="font-semibold">{row.takip_kodu || '—'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={kart}>
          <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 ${koyu ? 'border-slate-700/70' : 'border-slate-200'}`}>
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>Aktif İş Paketleri</h2>
              <p className={`mt-0.5 text-[11px] ${altMetin}`}>SMD ve DIP adımları canlı olarak yansır.</p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {paketler.length} paket
            </span>
          </div>
          {paketler.length === 0 ? (
            <p className={`px-4 py-8 text-center text-xs ${altMetin}`}>Aktif dizgi iş paketi yok.</p>
          ) : (
            <div className={`divide-y ${koyu ? 'divide-slate-700/70' : 'divide-slate-200'}`}>
              {paketler.map((p) => {
                const sonraki = dizgiSonrakiAdim(p.durum || '');
                const smdAsamasinda = p.durum === 'smd_diziliyor';
                const token = p.public_token || '';
                const anahtar = p.id;
                const meşgul = islemYapiliyor === anahtar;
                const adim = Math.max(0, Math.min(PORTAL_ADIMLAR.length - 1, dizgiAsamaSirasi(p.durum || '')));
                return (
                  <article key={p.id} className="min-w-0 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`font-mono text-xs font-black sm:text-sm ${koyu ? 'text-sky-300' : 'text-sky-700'}`}>
                            {p.takip_kodu || '—'}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${durumRengi(p.durum, koyu)}`}>
                            {dizgiDurumLabel(p.durum || '')}
                          </span>
                        </div>
                        <div className={`mt-1.5 truncate text-sm font-bold ${metin}`} title={p.part_ad}>
                          {p.part_ad}
                        </div>
                        <div className={`mt-1 flex flex-wrap items-center gap-2 text-[11px] ${altMetin}`}>
                          {p.part_kod && (
                            <span className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              koyu ? 'border-slate-600 bg-slate-800 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-600'
                            }`}>
                              {p.part_kod}
                            </span>
                          )}
                          <span className="font-semibold">{p.adet} adet</span>
                          <span>· {dizgiFirmaAdi(p.firma_sorumlu)}</span>
                          {p.updated_at && <span>· {formatDateTime(p.updated_at)}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className={`mb-1.5 flex items-center justify-between text-[10px] font-bold ${altMetin}`}>
                        <span>Süreç ilerlemesi</span>
                        <span>{adim + 1}/{PORTAL_ADIMLAR.length} · {dizgiDurumLabel(PORTAL_ADIMLAR[adim])}</span>
                      </div>
                      <div className="flex gap-1">
                        {PORTAL_ADIMLAR.map((adimDurum, index) => (
                          <div
                            key={adimDurum}
                            title={dizgiDurumLabel(adimDurum)}
                            className={`h-1.5 flex-1 rounded-full ${
                              index <= adim
                                ? ADIM_DOLU_RENK[index]
                                : koyu ? 'bg-slate-700' : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {smdAsamasinda ? (
                        <>
                          <button
                            type="button"
                            className={btn}
                            disabled={meşgul || !token}
                            onClick={() => void calistir(
                              anahtar,
                              () => tamamlaDizgiSmd(token, 'direkt', notunuAl(anahtar)),
                              `${p.takip_kodu} doğrudan DIP dizgiye devredildi.`
                            )}
                          >
                            <Truck className="h-4 w-4" /> Direkt DIP Dizgiye Geçir
                          </button>
                          <button
                            type="button"
                            className={btnYardimci}
                            disabled={meşgul || !token}
                            onClick={() => void calistir(
                              anahtar,
                              () => tamamlaDizgiSmd(token, 'ara_stok', notunuAl(anahtar)),
                              `${p.takip_kodu} DIP ara stoğa alındı.`
                            )}
                          >
                            <Layers3 className="h-4 w-4" /> DIP Ara Stoğa Al
                          </button>
                        </>
                      ) : sonraki ? (
                        <button
                          type="button"
                          className={btn}
                          disabled={meşgul || !token}
                          onClick={() => void calistir(
                            anahtar,
                            () => updateDizgiPublic(token, sonraki.durum, notunuAl(anahtar)),
                            `${p.takip_kodu}: ${sonraki.label}`
                          )}
                        >
                          <CheckCircle2 className="h-4 w-4" /> {sonraki.label}
                        </button>
                      ) : (
                        <span className={`text-xs font-semibold ${altMetin}`}>Bu paket için atölye adımı yok.</span>
                      )}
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

        <footer className={`pb-4 text-center text-[11px] font-semibold ${altMetin}`}>
          EWATT Elektronik Üretim Sistemleri • Canlı Süreç Portalı
        </footer>
      </main>
    </div>
  );
};
