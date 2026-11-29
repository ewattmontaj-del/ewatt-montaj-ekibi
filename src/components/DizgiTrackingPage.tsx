import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { CorporateTitle } from './BrandLogo';
import {
  DIZGI_ALICI_BIRIM,
  dizgiAsamaSirasi,
  dizgiFirmaAdi,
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
    baslik: 'DIP Bölümü',
    aciklama: 'SMD tamamlandıktan sonra açılır',
    baslangic: 3,
    bitis: 4,
    durumlar: ['dip_devredildi', 'dip_diziliyor'],
  },
  {
    no: 3,
    baslik: `${DIZGI_ALICI_BIRIM} & Kalite Kontrol`,
    aciklama: 'Salt okunur canlı izleme',
    baslangic: 5,
    bitis: 6,
    durumlar: ['ewatt_devredildi', 'stok_onaylandi'],
  },
  {
    no: 4,
    baslik: 'DIP Ara Stok (Bekleme)',
    aciklama: 'SMD tamamlandı; adet DIP dizgi için bekliyor',
    baslangic: 7,
    bitis: 7,
    durumlar: ['smd_ara_stokta'],
  },
];

/** URL'de ?dizgi=TOKEN varsa giriş ekranı olmadan açılan ortak takip sayfası. */
export const DizgiTrackingPage: React.FC<Props> = ({ token }) => {
  const [kayit, setKayit] = useState<DizgiPublicKayit | null>(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  const [not, setNot] = useState('');
  const [islemYapiliyor, setIslemYapiliyor] = useState(false);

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

  const ilerlet = async () => {
    if (!kayit || islemYapiliyor) return;
    const sonraki = dizgiSonrakiAdim(kayit.durum);
    if (!sonraki) return;
    setIslemYapiliyor(true);
    setHata(null);
    try {
      const guncel = await updateDizgiPublic(token, sonraki.durum, not);
      setKayit(guncel);
      setNot('');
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
  const araStokta = kayit.durum === 'smd_ara_stokta';
  const saltOkunur = dizgiSaltOkunurMu(kayit.durum);
  const sonraki = dizgiSonrakiAdim(kayit.durum);
  const gecmis = Array.isArray(kayit.durum_gecmisi) ? kayit.durum_gecmisi : [];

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
            İş Paketi No: <b className="font-mono text-[#2B2B2B]">{kayit.takip_kodu}</b>
          </p>
        </div>

        {saltOkunur && (
          <div className="rounded-2xl border-2 border-[#5EBE2F] bg-[#5EBE2F]/10 p-4 text-center space-y-2">
            <div className="flex items-center justify-center gap-2 text-[#2E7D32] font-black text-sm">
              <LockKeyhole className="w-5 h-5" />
              <span>Salt Okunur Canlı İzleme Modu</span>
            </div>
            <p className="text-sm font-semibold text-[#2B2B2B] leading-relaxed">
              {araStokta
                ? 'SMD dizgisi tamamlandı. Adet DIP ara stoğa alındı; DIP iş paketi EWatt admini tarafından açıldığında süreç buradan canlı izlenir.'
                : 'Dizgi tamamlandı ve EWatt Şarj Montaj Ekibine devredildi. Süreci buradan canlı izleyebilirsiniz.'}
            </p>
          </div>
        )}

        {hata && (
          <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{hata}</span>
          </div>
        )}

        {/* İş paketi özeti */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wide text-[#0090D9] break-words">
              Elektronik Dizgi İş Paketi
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-[#3A3A3A]">
              {dizgiDurumLabel(kayit.durum)}
            </span>
          </div>

          <div className="space-y-2.5">
            <div>
              <div className="text-[11px] text-[#6B7280]">İş Paketi No</div>
              <div className="font-mono font-black text-[#2B2B2B]">{kayit.takip_kodu}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Ürün / Kart Kodu</div>
              <div className="mt-0.5">
                {kayit.part_kod ? (
                  <span
                    title="Ürün / Kart Kodu"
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
              <div className="text-[11px] text-[#6B7280]">Ürün / Kart Adı</div>
              <div className="font-black text-[#2B2B2B] break-words">{kayit.part_ad}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-[#6B7280]">Adet</div>
              <div className="font-black font-mono text-[#2B2B2B]">{kayit.adet} adet</div>
            </div>
            <div>
              <div className="text-[11px] text-[#6B7280]">Dizgi Süreci</div>
              <div className="font-black text-[#2B2B2B]">
                {dizgiFirmaAdi(kayit.firma_sorumlu)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2.5">
              <Truck className="w-4 h-4 text-[#0090D9] shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] text-[#6B7280]">Dizgi Süreci</div>
                <div className="font-bold text-[#2B2B2B] truncate">
                  {dizgiFirmaAdi(kayit.firma_sorumlu)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2.5">
              <ShieldCheck className="w-4 h-4 text-[#5EBE2F] shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] text-[#6B7280]">Alıcı Birim</div>
                <div className="font-bold text-[#2B2B2B] truncate">{DIZGI_ALICI_BIRIM}</div>
              </div>
            </div>
          </div>

          {kayit.firma_notu && (
            <div className="text-xs text-[#6B7280]">
              Dizgi Süreci notu:{' '}
              <span className="italic text-[#3A3A3A]">“{kayit.firma_notu}”</span>
            </div>
          )}
        </section>

        {/* 3 aşamalı devir kartları */}
        <div className="space-y-4">
          {ASAMALAR.map((asama) => {
            // Ara stok terminal durumunda DIP / EWatt kartları açılmaz; yalnızca
            // SMD kartı tamamlanmış, ara stok kartı ise "Şu An" olarak gösterilir.
            const acik = araStokta
              ? asama.no <= 1 || asama.no === 4
              : mevcutSira >= asama.baslangic;
            const tamamlandi = araStokta ? asama.no === 1 : mevcutSira > asama.bitis;
            const buAsamada = !tamamlandi && acik;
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
                      const gecildi = araStokta
                        ? sira <= dizgiAsamaSirasi('smd_diziliyor')
                        : mevcutSira > sira;
                      const suAn = mevcutSira === sira;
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

                {buAsamada && sonraki && !saltOkunur && (
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                    <input
                      value={not}
                      onChange={(e) => setNot(e.target.value)}
                      placeholder="Aşama notu (opsiyonel)"
                      className="w-full min-h-11 sm:min-h-0 rounded-xl bg-white border border-slate-200 px-3 py-2 text-base sm:text-xs text-[#2B2B2B] placeholder-slate-400 focus:outline-none focus:border-[#0090D9]"
                    />
                    {kayit.durum === 'smd_diziliyor' ? (
                      <div className="grid grid-cols-1 gap-2">
                        <button
                          onClick={() => void smdTamamla('direkt')}
                          disabled={islemYapiliyor}
                          className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Direkt DIP Dizgiye Geçir
                        </button>
                        <button
                          onClick={() => void smdTamamla('ara_stok')}
                          disabled={islemYapiliyor}
                          className="w-full flex items-center justify-center gap-2 px-4 py-3 border-2 border-[#0090D9] bg-[#0090D9]/10 text-[#006b9f] font-black text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                        >
                          DIP Ara Stoğa Al (Bekleme Stoğu)
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => void ilerlet()}
                        disabled={islemYapiliyor}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {islemYapiliyor ? 'Güncelleniyor...' : sonraki.label}
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* EWatt / Kalite Kontrol sonucu */}
        {kayit.durum === 'stok_onaylandi' && (
          <section className="bg-white rounded-2xl border border-[#5EBE2F]/50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black text-[#2E7D32]">
              <ShieldCheck className="w-5 h-5" /> Kalite Kontrol Onaylandı
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-[#6B7280]">Sağlam: </span>
                <b className="font-mono text-[#2B2B2B]">{kayit.saglam_adet ?? 0}</b>
              </div>
              <div>
                <span className="text-[#6B7280]">Hatalı: </span>
                <b className="font-mono text-[#2B2B2B]">{kayit.hatali_adet}</b>
              </div>
            </div>
            {kayit.qc_yapan && (
              <div className="text-xs text-[#6B7280]">
                Onaylayan: <b className="text-[#2B2B2B]">{kayit.qc_yapan}</b>
              </div>
            )}
            {kayit.qc_notu && (
              <div className="text-xs text-[#6B7280] italic">“{kayit.qc_notu}”</div>
            )}
          </section>
        )}

        {/* Zaman çizelgesi */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4">
          <h2 className="text-sm font-black text-[#2B2B2B] mb-3">Zaman Çizelgesi</h2>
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
                      {adim.yapan ? ` · ${dizgiFirmaAdi(adim.yapan)}` : ''}
                    </div>
                    {adim.not && (
                      <div className="text-xs text-[#3A3A3A] italic mt-0.5">
                        “{adim.not}”
                      </div>
                    )}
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
