import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';
import { CorporateTitle } from './BrandLogo';
import {
  DIZGI_ALICI_BIRIM,
  dizgiAksiyonEtiketi,
  dizgiAktarimDurumLabel,
  dizgiAktarimOzeti,
  dizgiAktarimSonrakiAdim,
  dizgiAsamaSirasi,
  dizgiDurumLabel,
  dizgiSaltOkunurMu,
  dizgiSonrakiAdim,
} from '../stok/dizgi';
import { getDizgiPublic, tamamlaDizgiSmd, updateDizgiPublic } from '../stok/stokApi';
import { DizgiPublicKayit } from '../stok/types';
import { formatDateTime } from '../stok/ui';

interface Props {
  token: string;
}

interface AsamaKarti {
  no: number;
  baslik: string;
  aciklama: string;
  baslangic: number;
  bitis: number;
  durumlar: string[];
}

const ASAMALAR: AsamaKarti[] = [
  {
    no: 1,
    baslik: 'SMD Bölümü',
    aciklama: 'Kartların teslim alınması ve SMD dizgi işlemi',
    baslangic: 0,
    bitis: 2,
    durumlar: ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'],
  },
  {
    no: 2,
    baslik: 'DIP Ara Stok',
    aciklama: 'SMD tamamlandı; adet DIP dizgi için ara stokta bekliyor',
    baslangic: 3,
    bitis: 3,
    durumlar: ['smd_ara_stokta'],
  },
  {
    no: 3,
    baslik: 'DIP Bölümü',
    aciklama: 'DIP dizgi işlemi ve kalite kontrole hazırlık',
    baslangic: 4,
    bitis: 5,
    durumlar: ['dip_devredildi', 'dip_diziliyor'],
  },
  {
    no: 4,
    baslik: `${DIZGI_ALICI_BIRIM} & Kalite Kontrol`,
    aciklama: 'Kalite kontrol onayı ve hazır kart stoğuna alım',
    baslangic: 6,
    bitis: 7,
    durumlar: ['ewatt_devredildi', 'stok_onaylandi'],
  },
];

/** URL'de ?dizgi=TOKEN varsa giriş ekranı olmadan açılan ortak takip sayfası. */
export const DizgiTrackingPage: React.FC<Props> = ({ token }) => {
  const [kayit, setKayit] = useState<DizgiPublicKayit | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [not, setNot] = useState('');
  const [islemYapiliyor, setIslemYapiliyor] = useState(false);
  // Kısmi DIP başlangıcı için adet girişi (smd_ara_stokta → dip_devredildi)
  const [kismiAdet, setKismiAdet] = useState<number | null>(null);

  const yukle = useCallback(
    async (silent = false) => {
      if (!silent) setYukleniyor(true);
      if (!silent) setHata(null);
      try {
        const veri = await getDizgiPublic(token);
        setKayit(veri);
        setHata(null);
      } catch (err: any) {
        if (!silent) setHata(err?.message || 'Takip bilgileri yüklenemedi.');
      } finally {
        if (!silent) setYukleniyor(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void yukle();
  }, [yukle]);

  // Canlı izleme: açık kalan sekmelerde durumu sessizce tazeler.
  useEffect(() => {
    const interval = window.setInterval(() => {
      void yukle(true);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [yukle]);

  const smdTamamla = async (secenek: 'direkt' | 'ara_stok') => {
    if (!kayit || islemYapiliyor) return;
    setIslemYapiliyor(true);
    setHata(null);
    try {
      const guncel = await tamamlaDizgiSmd(token, secenek, not);
      setKayit(guncel);
      setNot('');
    } catch (err: any) {
      setHata(err?.message || 'SMD tamamlama kaydedilemedi.');
    } finally {
      setIslemYapiliyor(false);
    }
  };

  const ilerlet = async (adet?: number, aktarimNo?: number) => {
    if (!kayit || islemYapiliyor) return;
    const sonraki = dizgiAktarimSonrakiAdim(kayit) || dizgiSonrakiAdim(kayit.durum);
    if (!sonraki) return;
    setIslemYapiliyor(true);
    setHata(null);
    try {
      const guncel = await updateDizgiPublic(token, sonraki.durum, not, adet, aktarimNo);
      setKayit(guncel);
      setNot('');
      setKismiAdet(null);
    } catch (err: any) {
      setHata(err?.message || 'Aşama güncellenemedi.');
    } finally {
      setIslemYapiliyor(false);
    }
  };

  if (yukleniyor && !kayit) {
    return (
      <div className="min-h-screen bg-[#F6F8F6] flex flex-col items-center justify-center gap-4 font-sans text-[#3A3A3A]">
        <CorporateTitle variant="header" tone="dark" showSubtitle={false} />
        <div className="flex items-center gap-2 text-sm font-bold text-[#2B2B2B]">
          <RefreshCw className="w-4 h-4 animate-spin" />
          Dizgi bilgileri yükleniyor...
        </div>
      </div>
    );
  }

  // Geçersiz / bulunamayan link: yönetim paneline giden hiçbir bağlantı yok.
  if (!kayit) {
    return (
      <div className="min-h-screen bg-[#F6F8F6] flex flex-col items-center justify-center p-6 text-center font-sans text-[#3A3A3A]">
        <CorporateTitle variant="header" tone="dark" showSubtitle={false} />
        <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200 max-w-md w-full shadow-sm mt-6">
          <AlertCircle className="w-9 h-9 text-[#0090D9] mx-auto mb-4" />
          <h1 className="text-xl font-black text-[#2B2B2B] mb-2">
            Takip Linki Bulunamadı
          </h1>
          <p className="text-sm leading-relaxed">
            {hata || 'Bu takip linkine ait bir dizgi kaydı bulunamadı. Lütfen size iletilen linki kontrol ediniz.'}
          </p>
        </div>
        <CorporateTitle
          variant="footer"
          tone="dark"
          className="justify-center mt-8 opacity-70"
        />
      </div>
    );
  }

  const mevcutSira = dizgiAsamaSirasi(kayit.durum);
  const saltOkunur = dizgiSaltOkunurMu(kayit.durum);
  const aktarimSonraki = dizgiAktarimSonrakiAdim(kayit);
  const eskiSonraki = dizgiSonrakiAdim(kayit.durum);
  const aktarimOzeti = dizgiAktarimOzeti(kayit);
  const gecmis = Array.isArray(kayit.durum_gecmisi) ? kayit.durum_gecmisi : [];
  // Yeni DIP aktarımında en fazla pakette kalan adet seçilebilir; eski kısmi
  // mantıktaki gibi ana `adet` değişmez.
  const aktarimMaxAdet =
    aktarimSonraki && aktarimSonraki.tur === 'yeni' ? aktarimSonraki.maxAdet ?? aktarimOzeti.kalan : null;
  const kismiGoster =
    !!aktarimSonraki && aktarimSonraki.tur === 'yeni' && aktarimSonraki.durum === 'dip_devredildi';
  const aksiyonEtiketi =
    aktarimSonraki && (aktarimSonraki.tur === 'baslat' || aktarimSonraki.tur === 'bitir')
      ? aktarimSonraki.label
      : eskiSonraki
      ? dizgiAksiyonEtiketi(kayit.durum, eskiSonraki.label)
      : '';

  return (
    <div className="min-h-screen bg-[#F6F8F6] flex flex-col font-sans text-[#3A3A3A]">
      <header className="bg-white px-4 sm:px-6 py-4 border-b border-slate-200 sticky top-0 z-30 shadow-sm">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <CorporateTitle
              variant="header"
              tone="dark"
              showSubtitle={false}
              wrapOnMobile
            />
            <div className="hidden sm:block whitespace-nowrap truncate mt-0.5 font-semibold text-[10px] text-[#6B7280] tracking-[0.14em]">
              STOK • ÜRETİM • TEKNİK SERVİS
            </div>
          </div>
          <button
            onClick={() => void yukle()}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#F6F8F6] hover:bg-slate-200 text-[#2B2B2B] text-xs font-bold rounded-lg transition-colors border border-slate-200 cursor-pointer shrink-0"
            title="Durumu Yenile"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${yukleniyor ? 'animate-spin' : ''}`} />
            Yenile
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-xl mx-auto w-full px-4 py-6 space-y-5">
        <div className="text-center space-y-1">
          <h1 className="text-xl sm:text-2xl font-black text-[#2B2B2B]">
            Kart Dizgi Süreç Takip Ekranı
          </h1>
          <p className="text-xs text-[#6B7280]">
            Takip No: <b className="font-mono text-[#2B2B2B]">{kayit.takip_kodu}</b>
          </p>
        </div>

        {saltOkunur && (
          <div className="rounded-2xl border-2 border-[#5EBE2F] bg-[#5EBE2F]/10 p-4 text-center space-y-2">
            <div className="flex items-center justify-center gap-2 text-[#2E7D32] font-black text-sm">
              {kayit.durum === 'stok_onaylandi' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <LockKeyhole className="w-5 h-5" />
              )}
              <span>
                {kayit.durum === 'stok_onaylandi'
                  ? 'Kalite Kontrol Tamamlandı — Hazır Kart Stoğuna Alındı'
                  : 'EWATT Montaj Ekibi — Kalite Kontrol Onayı Bekleniyor'}
              </span>
            </div>
            <p className="text-sm font-semibold text-[#2B2B2B] leading-relaxed">
              {kayit.durum === 'stok_onaylandi'
                ? 'Kalite kontrol tamamlandı ve kartlar hazır kart stoğuna alındı.'
                : 'DIP dizgi tamamlandı ve kartlar EWATT Montaj Ekibine devredildi. Bu aşamadan sonraki ilerletme kilitlidir; son onay yalnızca yetkili yönetici tarafından yapılır.'}
            </p>
          </div>
        )}

        {hata && (
          <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{hata}</span>
          </div>
        )}

        {/* Üretim talebi özeti — dış linkte yalnızca takip bilgileri gösterilir. */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wide text-[#0090D9] break-words">
              EWATT | Kart Dizgi Üretim Talebi
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-[#3A3A3A]">
              {dizgiDurumLabel(kayit.durum)}
            </span>
          </div>

          <div className="space-y-2.5">
            <div>
              <div className="text-[11px] text-[#6B7280]">Takip No</div>
              <div className="font-mono font-black text-[#2B2B2B]">{kayit.takip_kodu}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Kart Kodu</div>
              <div className="mt-0.5">
                {kayit.part_kod ? (
                  <span
                    title="Kart Kodu"
                    className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wide text-sky-800"
                  >
                    {kayit.part_kod}
                  </span>
                ) : (
                  <span className="font-bold text-[#2B2B2B]">—</span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Tam Model / Kart İsmi</div>
              <div className="font-black text-[#2B2B2B] break-words">{kayit.part_ad}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-[#6B7280]">Üretim Adedi</div>
              <div className="font-black font-mono text-[#2B2B2B]">{kayit.adet} adet</div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Güncel Aşama</div>
              <div className="font-black text-[#2B2B2B] break-words">
                {dizgiDurumLabel(kayit.durum)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">DIP'e Aktarılan</div>
              <div className="font-black font-mono text-[#2B2B2B]">
                {aktarimOzeti.toplamAktarilan} adet
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">DIP Bekleyen</div>
              <div className="font-black font-mono text-[#2B2B2B]">{aktarimOzeti.kalan} adet</div>
            </div>
          </div>
        </section>

        {/* DIP aktarımları: her aktarım kendi DIP/KK durumunu taşır. */}
        {aktarimOzeti.aktarimlar.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-sm font-black text-[#2B2B2B]">DIP Aktarımları</h2>
              <span className="text-[11px] font-bold text-[#6B7280]">
                {aktarimOzeti.kkTamamlanan.length}/{aktarimOzeti.aktarimlar.length} tamamlandı
              </span>
            </div>
            <div className="space-y-2">
              {aktarimOzeti.aktarimlar.map((aktarim) => {
                const siradaki =
                  !!aktarimSonraki &&
                  (aktarimSonraki.tur === 'baslat' || aktarimSonraki.tur === 'bitir') &&
                  aktarimSonraki.aktarimNo === aktarim.no;
                return (
                  <div
                    key={aktarim.no}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
                      siradaki
                        ? 'border-[#0090D9] bg-[#0090D9]/5'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#2B2B2B]">
                        #{aktarim.no} · {aktarim.adet} adet
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        {dizgiAktarimDurumLabel(aktarim.durum)}
                        {aktarim.durum === 'kk_tamamlandi' &&
                        (aktarim.kk_kabul_adet !== null && aktarim.kk_kabul_adet !== undefined)
                          ? ` · ${aktarim.kk_kabul_adet} kabul / ${aktarim.kk_red_adet ?? 0} red`
                          : ''}
                      </div>
                    </div>
                    {siradaki && (
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-[#0090D9] text-white whitespace-nowrap">
                        Sıradaki
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Süreç aşama kartları: SMD → DIP Ara Stok → DIP → KK/Hazır Kart Stoğu */}
        <div className="space-y-4">
          {ASAMALAR.map((asama) => {
            // Tek akış: SMD → DIP Ara Stok → DIP → KK/Hazır Kart Stoğu aynı
            // kayıt üzerinde sırayla açılır.
            const acik = mevcutSira >= asama.baslangic;
            const tamamlandi =
              mevcutSira > asama.bitis ||
              (kayit.durum === 'stok_onaylandi' && asama.no === ASAMALAR.length);
            const buAsamada = acik && !tamamlandi;
            return (
              <section
                key={asama.no}
                className={`rounded-2xl border p-4 transition-all ${
                  !acik
                    ? 'bg-slate-50 border-slate-200 opacity-70'
                    : tamamlandi
                    ? 'bg-[#5EBE2F]/5 border-[#5EBE2F]/60'
                    : 'bg-white border-[#0090D9]/50 shadow-sm'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center font-black text-xs shrink-0 ${
                          tamamlandi
                            ? 'bg-[#5EBE2F] text-white'
                            : acik
                            ? 'bg-[#0090D9] text-white'
                            : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        {tamamlandi ? <CheckCircle2 className="w-4 h-4" /> : asama.no}
                      </span>
                      <h2 className="font-black text-[#2B2B2B] text-sm">{asama.baslik}</h2>
                    </div>
                    <p className="text-[11px] text-[#6B7280] mt-1 ml-8">{asama.aciklama}</p>
                  </div>
                  {tamamlandi && (
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-[#5EBE2F] text-white whitespace-nowrap">
                      Tamamlandı • İzleme Modu
                    </span>
                  )}
                  {!acik && (
                    <span className="flex items-center gap-1 text-[10px] font-bold text-slate-500 whitespace-nowrap">
                      <LockKeyhole className="w-3 h-3" /> Kapalı
                    </span>
                  )}
                </div>

                {acik && (
                  <div className="mt-3 space-y-1.5">
                    {asama.durumlar.map((durum) => {
                      const sira = dizgiAsamaSirasi(durum);
                      const tamamlandiDurum = kayit.durum === 'stok_onaylandi';
                      const gecildi = mevcutSira > sira || (tamamlandiDurum && sira <= mevcutSira);
                      const suAn = mevcutSira === sira && !tamamlandiDurum;
                      return (
                        <div
                          key={durum}
                          className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all ${
                            suAn
                              ? 'bg-[#0090D9]/10 border-[#0090D9] text-[#2B2B2B] font-bold'
                              : gecildi
                              ? 'bg-white border-slate-200 text-[#5EBE2F]'
                              : 'bg-slate-50 border-slate-200 text-slate-400 opacity-60'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                              gecildi || suAn ? 'bg-[#5EBE2F] text-white' : 'bg-slate-200 text-slate-500'
                            }`}
                          >
                            {gecildi ? <CheckCircle2 className="w-3.5 h-3.5" /> : sira - asama.baslangic + 1}
                          </span>
                          <span className="flex-1 text-xs">{dizgiDurumLabel(durum)}</span>
                          {suAn && (
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-[#0090D9] text-white">
                              Şu An
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {buAsamada && aktarimSonraki && !saltOkunur && (
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                    <input
                      value={not}
                      onChange={(e) => setNot(e.target.value)}
                      placeholder="Aşama notu (opsiyonel)"
                      className="w-full min-h-11 sm:min-h-0 rounded-xl bg-white border border-slate-200 px-3 py-2 text-base sm:text-xs text-[#2B2B2B] placeholder-slate-400 focus:outline-none focus:border-[#0090D9]"
                    />
                    {/* Kısmi DIP aktarımı: ana adet değişmez, seçilen adet ayrı izlenir. */}
                    {kismiGoster && aktarimMaxAdet !== null && (
                      <div className="space-y-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-[#2B2B2B]">
                          <span className="w-7 h-7 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center font-black text-[10px]">i</span>
                          DIP Dizgiye Alınacak Adet (en fazla {aktarimMaxAdet})
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={aktarimMaxAdet}
                          value={kismiAdet ?? aktarimMaxAdet}
                          onChange={(e) => {
                            const val = e.target.value === '' ? null : Math.min(Math.max(1, parseInt(e.target.value) || 1), aktarimMaxAdet);
                            setKismiAdet(val);
                          }}
                          placeholder={`Varsayılan: ${aktarimMaxAdet} adet (kalanın tamamı)`}
                          className="w-full min-h-11 sm:min-h-0 rounded-xl bg-white border border-slate-200 px-3 py-2 text-base sm:text-xs text-[#2B2B2B] placeholder-slate-400 focus:outline-none focus:border-[#0090D9]"
                        />
                        {kismiAdet !== null && kismiAdet < aktarimMaxAdet && (
                          <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-3 py-2 border border-amber-200">
                            Kısmi seçim: <b>{kismiAdet}</b> adet DIP'e gidecek, <b>{aktarimMaxAdet - kismiAdet}</b> adet sonraki DIP aktarımı için pakette kalacak.
                          </p>
                        )}
                      </div>
                    )}
                    {kayit.durum === 'smd_diziliyor' ? (
                      <button
                        onClick={() => void smdTamamla('ara_stok')}
                        disabled={islemYapiliyor}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {islemYapiliyor
                          ? 'Güncelleniyor...'
                          : 'SMD Tamamlandı → DIP Ara Stoğa Aktar'}
                      </button>
                    ) : (
                      <button
                        onClick={() =>
                          void ilerlet(
                            aktarimSonraki.tur === 'yeni'
                              ? kismiAdet ?? aktarimMaxAdet ?? undefined
                              : undefined,
                            aktarimSonraki.tur === 'baslat' || aktarimSonraki.tur === 'bitir'
                              ? aktarimSonraki.aktarimNo
                              : undefined
                          )
                        }
                        disabled={islemYapiliyor}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {islemYapiliyor ? 'Güncelleniyor...' : aksiyonEtiketi}
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* Aşama geçmişi — yalnızca aşama ve zaman; iç notlar dış linkte gösterilmez. */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4">
          <h2 className="text-sm font-black text-[#2B2B2B] mb-3">Aşama Geçmişi</h2>
          {gecmis.length === 0 ? (
            <p className="text-xs text-[#6B7280]">Henüz kaydedilmiş bir adım yok.</p>
          ) : (
            <div className="space-y-3">
              {gecmis.map((adim, index) => (
                <div key={`${adim.zaman}-${index}`} className="flex gap-3">
                  <div className="flex flex-col items-center shrink-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#5EBE2F] mt-1" />
                    {index < gecmis.length - 1 && (
                      <span className="w-px flex-1 bg-slate-200 mt-1" />
                    )}
                  </div>
                  <div className="min-w-0 pb-1">
                    <div className="text-xs font-bold text-[#2B2B2B]">
                      {dizgiDurumLabel(adim.asama)}
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      {formatDateTime(adim.zaman)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="pt-2 border-t border-slate-200 text-center">
          <CorporateTitle variant="footer" tone="dark" className="justify-center" />
        </div>
      </main>

      <footer className="py-6 text-center text-xs text-[#3A3A3A] opacity-70 border-t border-slate-200 mt-auto">
        © EWATT | STK • MFG • SRV — Stok, Üretim &amp; Teknik Servis Takip Sistemi
      </footer>
    </div>
  );
};
