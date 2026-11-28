/**
 * EWATT | DIZGI — fason dizgi atölyesi için bağımsız PWA ekranı.
 *
 * ?portal=dizgi veya /dizgi-portal adresinde ana uygulama kabuğu olmadan açılır.
 * PIN / oturum gerekmez. Yalnızca dizgi iş paketleri ve DIP ara stok bakiyeleri
 * okunur; SMD/DIP adımları ilerletilebilir. QC onayı burada yoktur.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  CircleDot,
  Layers3,
  Moon,
  PackageCheck,
  RefreshCw,
  Sun,
  Truck,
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
import { formatDateTime } from './ui';
import {
  DIZGI_ALICI_BIRIM,
  dizgiDurumLabel,
  dizgiFirmaAdi,
  dizgiPortalAktifMi,
  dizgiTakipUrl,
  dizgiSonrakiAdim,
} from './dizgi';
import {
  aboneDizgiPortal,
  fetchDizgiPortalFeed,
  tamamlaDizgiSmd,
  updateDizgiPublic,
} from './stokApi';
import { DizgiPortalKayit } from './types';

type Tema = 'light' | 'dark';

const THEME_KEY = 'ewatt_dizgi_theme';
const AKTIF_DURUMLAR = ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi', 'dip_diziliyor'];
const TAMAMLANAN_DURUMLAR = ['ewatt_devredildi', 'stok_onaylandi'];

function temaBaslat(): Tema {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function durumRengi(durum: string | null | undefined): string {
  if (durum === 'dip_devredildi' || durum === 'dip_diziliyor') return 'bg-amber-100 text-amber-800 border-amber-300';
  if (durum === 'smd_diziliyor') return 'bg-sky-100 text-sky-800 border-sky-300';
  if (TAMAMLANAN_DURUMLAR.includes(durum || '')) return 'bg-emerald-100 text-emerald-800 border-emerald-300';
  return 'bg-slate-100 text-slate-700 border-slate-300';
}

export const DizgiPortalPage: React.FC = () => {
  const [tema, setTema] = useState<Tema>(temaBaslat);
  const [kayitlar, setKayitlar] = useState<DizgiPortalKayit[]>([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [islemYapiliyor, setIslemYapiliyor] = useState<string | null>(null);
  const [notlar, setNotlar] = useState<Record<string, string>>({});
  const [bildirimDurumu, setBildirimDurumu] = useState('');
  const ilkYuklemeRef = useRef(true);
  const bilinenIdRef = useRef<Set<string>>(new Set());

  const koyu = tema === 'dark';

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, tema);
    } catch {
      // Depolama kapalıysa tema yalnızca bu oturumda kalır.
    }
    // index.css'teki gövde paleti portal temasıyla aynı yöne gider.
    document.documentElement.setAttribute('data-theme', tema);
  }, [tema]);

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
        uyar('EWATT | DIZGI — Yeni Talimat', yeni);
      }
      bilinenIdRef.current.add(kayit.id);
      void yukle(true);
    });

    // Realtime kesintisinde canlı ekranı iyileştiren güvenli yenileme.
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
  const arStoklar = useMemo(
    () => kayitlar.filter((k) => k.kayit_turu === 'ara_stok' && Number(k.adet) > 0),
    [kayitlar]
  );

  const sayimlar = useMemo(() => {
    const toplam = (list: DizgiPortalKayit[]) => list.reduce((sum, k) => sum + Number(k.adet || 0), 0);
    return {
      araStok: toplam(arStoklar),
      smd: toplam(paketler.filter((k) => ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'].includes(k.durum || ''))),
      dip: toplam(paketler.filter((k) => ['dip_devredildi', 'dip_diziliyor'].includes(k.durum || ''))),
      tamamlanan: toplam(kayitlar.filter((k) => TAMAMLANAN_DURUMLAR.includes(k.durum || ''))),
    };
  }, [arStoklar, paketler, kayitlar]);

  const kart = `rounded-2xl border ${koyu ? 'border-slate-700 bg-slate-900/80' : 'border-slate-200 bg-white'} shadow-sm`;
  const metin = koyu ? 'text-slate-100' : 'text-[#2B2B2B]';
  const altMetin = koyu ? 'text-slate-400' : 'text-slate-500';
  const btn = `inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
    koyu ? 'bg-[#2ED9A0] text-slate-950 hover:bg-[#23bf8b]' : 'bg-emerald-600 text-white hover:bg-emerald-500'
  }`;
  const btnYardimci = `inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer ${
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
      uyar('EWATT | DIZGI', mesaj);
    } catch (err: any) {
      setHata(err?.message || 'İşlem tamamlanamadı.');
    } finally {
      setIslemYapiliyor(null);
    }
  };

  const bildirimAc = async () => {
    if (!isPushConfigured()) {
      setBildirimDurumu('Push bildirimleri bu kurulumda etkin değil.');
      return;
    }
    const izin = await requestPushPermission();
    if (izin) {
      await initPushForUser('ewatt-dizgi-atolye', {
        role: 'dizgi',
        fullName: 'EWATT | DIZGI Atölyesi',
        isFounder: false,
      });
    }
    setBildirimDurumu(
      izin
        ? 'Bildirimler açık. Yeni iş paketlerinde sesli uyarı alacaksınız.'
        : `Bildirim izni: ${getPushPermissionState()}`
    );
  };

  const notunuAl = (id: string) => (notlar[id] || '').trim() || null;

  return (
    <div className={`min-h-screen font-sans transition-colors ${koyu ? 'bg-[#0B132B] text-slate-100' : 'bg-[#F6F8F6] text-[#3A3A3A]'}`}>
      <header className={`sticky top-0 z-20 border-b ${koyu ? 'border-slate-700 bg-[#111d38]/95' : 'border-slate-200 bg-white/95'} backdrop-blur`}>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-3 py-3 sm:px-5">
          <img src={EWATT_LOGO_SRC} alt="EWATT" className="h-9 w-auto max-w-[110px] object-contain sm:h-10" />
          <div className="min-w-0 flex-1">
            <div className={`truncate text-base font-black tracking-wide sm:text-lg ${metin}`}>EWATT | DIZGI</div>
            <div className={`truncate text-[10px] font-semibold sm:text-xs ${altMetin}`}>
              Fason Dizgi Atölyesi · SMD → DIP Ara Stok · {DIZGI_ALICI_BIRIM}
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/60 bg-emerald-50 px-2.5 py-1 text-[10px] font-black text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300">
            <CircleDot className="h-3 w-3" /> CANLI
          </span>
          <button
            type="button"
            onClick={() => setTema((prev) => (prev === 'light' ? 'dark' : 'light'))}
            className={btnYardimci}
            aria-label={koyu ? 'Açık temaya geç' : 'Koyu temaya geç'}
            title={koyu ? 'Açık tema' : 'Koyu tema'}
          >
            {koyu ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            <span className="hidden sm:inline">{koyu ? 'Açık' : 'Koyu'}</span>
          </button>
          <button type="button" onClick={() => void bildirimAc()} className={btnYardimci} title="Sesli ve push bildirimlerini aç">
            <BellRing className="h-4 w-4" />
            <span className="hidden sm:inline">Bildirimler</span>
          </button>
          <button type="button" onClick={() => void yukle()} className={btnYardimci} title="Listeyi yenile" disabled={yukleniyor}>
            <RefreshCw className={`h-4 w-4 ${yukleniyor ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-5 sm:py-6">
        {bildirimDurumu && (
          <div className={`rounded-xl border px-3 py-2 text-xs font-semibold ${koyu ? 'border-sky-500/40 bg-sky-500/10 text-sky-200' : 'border-sky-200 bg-sky-50 text-sky-800'}`}>
            {bildirimDurumu}
          </div>
        )}
        {hata && (
          <div className={`flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 ${koyu ? 'dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300' : ''}`}>
            <AlertCircle className="h-4 w-4 shrink-0" /> {hata}
          </div>
        )}
        {yukleniyor && kayitlar.length === 0 && (
          <div className={`${kart} flex items-center justify-center gap-2 p-8 text-sm ${altMetin}`}>
            <RefreshCw className="h-4 w-4 animate-spin" /> Canlı veriler yükleniyor...
          </div>
        )}

        <section aria-label="DIP Ara Stok & Süreç Özeti" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {[
            { label: 'DIP Ara Stokta Bekleyen', value: sayimlar.araStok, icon: <Layers3 className="h-4 w-4" />, ton: 'text-amber-600' },
            { label: "Aktif SMD'de Olan", value: sayimlar.smd, icon: <CircleDot className="h-4 w-4" />, ton: 'text-sky-600' },
            { label: "Aktif DIP'te Olan", value: sayimlar.dip, icon: <Truck className="h-4 w-4" />, ton: 'text-orange-600' },
            { label: 'Tamamlanan / Teslim Edilen', value: sayimlar.tamamlanan, icon: <CheckCircle2 className="h-4 w-4" />, ton: 'text-emerald-600' },
          ].map((kutu) => (
            <div key={kutu.label} className={`${kart} min-w-0 p-3 sm:p-4`}>
              <div className={`flex items-center gap-1.5 text-[10px] font-bold sm:text-xs ${altMetin}`}>
                <span className={kutu.ton}>{kutu.icon}</span>
                <span className="leading-tight">{kutu.label}</span>
              </div>
              <div className={`mt-2 text-2xl font-black tabular-nums sm:text-3xl ${metin}`}>{kutu.value}</div>
              <div className={`text-[10px] ${altMetin}`}>adet</div>
            </div>
          ))}
        </section>

        <section className={kart}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-inherit px-3 py-3 sm:px-4">
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>DIP Ara Stoktaki Bekleyen Kart Bakiyeleri</h2>
              <p className={`text-[11px] ${altMetin}`}>SMD hazır adedi · DIP başlatma yalnızca EWatt admini tarafından yapılır.</p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {arStoklar.length} kart
            </span>
          </div>
          {arStoklar.length === 0 ? (
            <p className={`px-3 py-6 text-center text-xs ${altMetin}`}>Şu anda bekleyen DIP ara stok bakiyesi yok.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
              {arStoklar.map((row) => (
                <div key={row.id} className={`rounded-xl border p-3 ${koyu ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
                  <div className={`truncate text-xs font-bold ${metin}`} title={row.part_ad}>{row.part_ad}</div>
                  {row.part_kod && <div className={`mt-0.5 font-mono text-[10px] ${altMetin}`}>Kod: {row.part_kod}</div>}
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div>
                      <div className={`text-[10px] ${altMetin}`}>Bekleyen adet</div>
                      <div className="text-2xl font-black tabular-nums text-amber-600">{row.adet}</div>
                    </div>
                    <div className={`min-w-0 text-right text-[10px] ${altMetin}`}>
                      <div className="truncate" title={row.takip_kodu || ''}>{row.takip_kodu || '—'}</div>
                      <div>Son SMD paketi</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={kart}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-inherit px-3 py-3 sm:px-4">
            <div>
              <h2 className={`text-sm font-black sm:text-base ${metin}`}>Aktif İş Paketleri</h2>
              <p className={`text-[11px] ${altMetin}`}>PIN gerekmez · yalnızca SMD ve DIP adımları güncellenir.</p>
            </div>
            <span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${koyu ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {paketler.length} paket
            </span>
          </div>
          {paketler.length === 0 ? (
            <p className={`px-3 py-8 text-center text-xs ${altMetin}`}>Aktif dizgi iş paketi yok.</p>
          ) : (
            <div className="divide-y divide-inherit">
              {paketler.map((p) => {
                const sonraki = dizgiSonrakiAdim(p.durum || '');
                const smdAsamasinda = p.durum === 'smd_diziliyor';
                const token = p.public_token || '';
                const anahtar = p.id;
                const meşgul = islemYapiliyor === anahtar;
                return (
                  <article key={p.id} className="min-w-0 p-3 sm:p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`font-mono text-xs font-black sm:text-sm ${koyu ? 'text-sky-300' : 'text-sky-700'}`}>
                            {p.takip_kodu || '—'}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${durumRengi(p.durum)}`}>
                            {dizgiDurumLabel(p.durum || '')}
                          </span>
                        </div>
                        <div className={`mt-1 truncate text-xs font-semibold ${metin}`} title={p.part_ad}>
                          {p.part_ad}{p.part_kod ? ` · ${p.part_kod}` : ''}
                        </div>
                        <div className={`mt-0.5 text-[11px] ${altMetin}`}>
                          {p.adet} adet · {dizgiFirmaAdi(p.firma_sorumlu)}
                          {p.updated_at ? ` · ${formatDateTime(p.updated_at)}` : ''}
                        </div>
                      </div>
                      {token && (
                        <a href={dizgiTakipUrl(token)} target="_blank" rel="noopener noreferrer" className={`${btnYardimci} shrink-0`}>
                          <PackageCheck className="h-4 w-4" /> Tekil Takip
                        </a>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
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
                        className={`min-w-0 flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${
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

        <footer className={`pb-4 text-center text-[10px] ${altMetin}`}>
          EWATT | DIZGI · Kalite Kontrol ve stok onayı yalnızca EWatt admininde yapılır.
        </footer>
      </main>
    </div>
  );
};
