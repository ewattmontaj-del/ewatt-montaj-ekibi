import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck, FileText, History, Printer } from 'lucide-react';
import { getCurrentUser } from '../authService';
import { StokCihaz, StokTestRaporu, TestSonucu } from './types';
import {
  fetchStokTestRaporlari,
  getFisImzalar,
  lookupServiceDeviceBySerial,
  type SerialLookupResult,
} from './stokApi';
import { lookupServiceHistoryBySerial, type ServiceHistorySummary } from './serviceHistory';
import {
  buildCihazSiciliRapor,
  type CihazSiciliRapor,
} from './cihazSiciliPdf';
import { CihazSiciliOnizlemeModal } from './CihazSiciliOnizlemeModal';
import { printTestRaporu } from './testRaporu';
import { formatStokDurumu } from './stokDurumu';
import { Badge, btnSecondary, formatDate, formatDateTime, Modal, Spinner } from './ui';

function testSonucEtiketi(sonuc: TestSonucu): string {
  return sonuc === 'GECTI' ? 'GEÇTİ (PASS)' : 'KALDI (FAIL)';
}

function testOlcumDegeri(value: number | null, birim: string): string {
  if (value === null || value === undefined) return '—';
  const sayi = Number(value);
  if (Number.isNaN(sayi)) return '—';
  const metin = Number.isInteger(sayi)
    ? String(sayi)
    : sayi.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${metin} ${birim}`;
}

const OzetAlani: React.FC<{
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}> = ({ label, children, mono }) => (
  <div className="min-w-0">
    <dt className="text-[11px] text-gray-400">{label}</dt>
    <dd className={`font-bold text-white break-words ${mono ? 'font-mono' : ''}`}>{children}</dd>
  </div>
);

function SicilDurumu({
  history,
  loading,
  error,
}: {
  history: ServiceHistorySummary | null;
  loading: boolean;
  error: boolean;
}) {
  if (loading) {
    return (
      <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] px-3.5 py-2">
        <Spinner label="Servis sicili sorgulanıyor..." />
      </div>
    );
  }

  if (error && !history) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-300">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
        <span className="font-bold">Servis geçmişi sorgulanamadı; kayıtlar kontrol edilemedi.</span>
      </div>
    );
  }

  if (!history || history.toplam === 0) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-300">
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        <span className="font-bold">İlk Kez / Henüz teknik servis kaydı bulunmuyor.</span>
      </div>
    );
  }

  const sonGelis =
    history.kayitlar
      .map((entry) => entry.receivedDate)
      .filter(Boolean)
      .sort()
      .pop() || history.sonGelis;

  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] px-3.5 py-2.5 text-xs">
        <History className="w-4 h-4 shrink-0 mt-0.5 text-[#2ED9A0]" />
        <div className="min-w-0">
          <p className="font-black text-white">
            Daha Önce {history.toplam} Kez Servise Geldi
            {sonGelis ? ` (Son geliş: ${formatDate(sonGelis)})` : ''}
          </p>
          {history.acik > 0 && (
            <p className="mt-1 flex items-start gap-1 font-bold text-red-300">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              Dikkat: Bu cihaz şu an zaten serviste görünüyor!
            </p>
          )}
        </div>
      </div>
      {error && (
        <p className="text-[11px] text-amber-300">
          Servis geçmişi kısmen sorgulanamadı; yukarıdaki kayıtlar yerel verilerden okundu.
        </p>
      )}
    </div>
  );
}

interface Props {
  open: boolean;
  device: StokCihaz | null;
  onClose: () => void;
  /** CustomerModal içinde üst katmanda açmak için kullanılır. */
  overlayClass?: string;
}

/** Stok listesinden veya servis formundan tek tıkla açılan cihaz sicili. */
export const DeviceRegistryModal: React.FC<Props> = ({
  open,
  device,
  onClose,
  overlayClass,
}) => {
  const [info, setInfo] = useState<SerialLookupResult | null>(null);
  const [history, setHistory] = useState<ServiceHistorySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [testRaporlari, setTestRaporlari] = useState<StokTestRaporu[]>([]);
  const [testRaporuError, setTestRaporuError] = useState('');
  const [raporBusy, setRaporBusy] = useState(false);
  const [raporError, setRaporError] = useState('');
  const [rapor, setRapor] = useState<CihazSiciliRapor | null>(null);
  const [onizlemeAcik, setOnizlemeAcik] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    const seriNo = device?.seri_no;
    if (!open || !seriNo) {
      setInfo(null);
      setHistory(null);
      setLoading(false);
      setHistoryError(false);
      setTestRaporlari([]);
      setTestRaporuError('');
      setRaporError('');
      setRapor(null);
      setOnizlemeAcik(false);
      return;
    }

    const istek = ++requestRef.current;
    setInfo(null);
    setHistory(null);
    setHistoryError(false);
    setTestRaporlari([]);
    setTestRaporuError('');
    setRaporError('');
    setRapor(null);
    setOnizlemeAcik(false);
    setLoading(true);

    void Promise.allSettled([
      lookupServiceDeviceBySerial(seriNo),
      lookupServiceHistoryBySerial(seriNo),
      fetchStokTestRaporlari(seriNo),
    ]).then(([infoResult, historyResult, testResult]) => {
      if (istek !== requestRef.current) return;
      if (infoResult.status === 'fulfilled') setInfo(infoResult.value);
      if (historyResult.status === 'fulfilled') {
        setHistory(historyResult.value);
      } else {
        setHistoryError(true);
      }
      if (testResult.status === 'fulfilled') {
        setTestRaporlari(testResult.value);
      } else {
        setTestRaporuError(
          testResult.reason?.message || 'Test raporları yüklenemedi.'
        );
      }
      setLoading(false);
    });

    return () => {
      requestRef.current += 1;
    };
  }, [open, device?.seri_no]);

  const modelAdi =
    info?.modelAdi ||
    [device?.stok_models?.kisa_ad, device?.stok_models?.tam_ad].filter(Boolean).join(' · ') ||
    '—';
  const sonServis = history?.kayitlar[history.kayitlar.length - 1] || null;
  const musteri =
    info?.musteriAdi || device?.musteri_adi || sonServis?.customerName || sonServis?.fullName || '—';
  const firma = info?.fisNo || device?.fatura_no || '—';
  const cikisTarihi = info?.cikisTarihi || null;

  /** Doğrudan indirme yapmaz; önce A4 kurumsal önizlemeyi açar. */
  const handleRaporAc = async () => {
    if (!device || raporBusy || loading) return;
    setRaporBusy(true);
    setRaporError('');
    try {
      const kayitliImzalar = await getFisImzalar('cihaz_sicil', [device.seri_no]);
      const hazirRapor = await buildCihazSiciliRapor({
        device,
        info,
        history,
        imzalar: kayitliImzalar.get(device.seri_no) || null,
      });
      setRapor(hazirRapor);
      setOnizlemeAcik(true);
    } catch (error) {
      console.error('[DeviceRegistryModal] Rapor önizlemesi hazırlanamadı:', error);
      setRaporError('Rapor önizlemesi hazırlanamadı. Lütfen tekrar deneyin.');
    } finally {
      setRaporBusy(false);
    }
  };

  const handleKapat = () => {
    // Önizleme açıkken Escape yalnızca önizlemeyi kapatır; sicil penceresi açık kalır.
    if (onizlemeAcik) {
      setOnizlemeAcik(false);
      return;
    }
    onClose();
  };

  return (
    <>
        <Modal
        open={open}
        onClose={handleKapat}
        title="Cihaz Sicili"
        subtitle={device?.seri_no ? `${device.seri_no} · Üretim, çıkış ve teknik servis geçmişi` : undefined}
        wide
        zIndexClass={overlayClass}
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            {raporError && (
              <span className="mr-auto text-[11px] font-semibold text-red-300">{raporError}</span>
            )}
            <button
              type="button"
              onClick={() => void handleRaporAc()}
              disabled={raporBusy || loading}
              title="Önce A4 kurumsal rapor önizlemesini açar; ardından yazdırma veya PDF indirme yapılır."
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#2ED9A0] hover:bg-[#23bf8b] active:bg-[#1aa87a] text-slate-950 font-bold text-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileText className="w-4 h-4" />
              {raporBusy ? 'Rapor hazırlanıyor...' : loading ? 'Sicil sorgulanıyor...' : 'PDF / Yazdır'}
            </button>
            <button type="button" onClick={handleKapat} className={btnSecondary}>
              Kapat
            </button>
          </div>
        }
      >
        {device && (
          <div className="space-y-4">
            <section className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3.5">
              <h4 className="mb-2.5 text-xs font-black text-white">Üst Kimlik Özeti</h4>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 text-[12px]">
                <OzetAlani label="Seri No" mono>
                  {info?.seriNo || device.seri_no}
                </OzetAlani>
                <OzetAlani label="Marka / Model">{modelAdi}</OzetAlani>
                <OzetAlani label="Üretim Tarihi">{formatDate(device.uretim_tarihi)}</OzetAlani>
                <OzetAlani label="Müşteriye Çıkış Tarihi">{formatDate(cikisTarihi)}</OzetAlani>
                <OzetAlani label="Fiş No" mono>
                  {firma}
                </OzetAlani>
                <OzetAlani label="Güncel Müşteri">{musteri}</OzetAlani>
                <OzetAlani label="Stok Durumu">
                  <Badge tone="blue">{formatStokDurumu(info?.durum || device.durum)}</Badge>
                </OzetAlani>
              </dl>
            </section>

            <SicilDurumu history={history} loading={loading} error={historyError} />

            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-black text-white">
                  <ClipboardCheck className="w-4 h-4 text-[#2ED9A0]" /> Test Raporları
                  {testRaporlari.length > 0 ? ` (${testRaporlari.length})` : ''}
                </h4>
                {testRaporlari.length > 0 && (
                  <span className="text-[11px] text-gray-400">Yeniden eskiye</span>
                )}
              </div>

              {loading && testRaporlari.length === 0 && !testRaporuError && (
                <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] px-3.5 py-2">
                  <Spinner label="Test raporları yükleniyor..." />
                </div>
              )}

              {testRaporuError && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold">Test raporları okunamadı.</p>
                    <p className="mt-0.5 break-words text-amber-200/90">{testRaporuError}</p>
                  </div>
                </div>
              )}

              {!loading && !testRaporuError && testRaporlari.length === 0 && (
                <p className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] px-3.5 py-2.5 text-xs text-gray-400">
                  Bu cihaz için henüz test raporu yok. “Barkodla Test Raporu” ekranından
                  ekleyebilirsiniz.
                </p>
              )}

              {testRaporlari.map((rapor) => {
                const gecti = rapor.sonuc === 'GECTI';
                return (
                  <article
                    key={rapor.id}
                    className="min-w-0 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={gecti ? 'green' : 'red'}>{testSonucEtiketi(rapor.sonuc)}</Badge>
                      <span className="text-[11px] font-bold text-gray-300">
                        {formatDateTime(rapor.test_tarihi)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!printTestRaporu(rapor, device)) {
                            setRaporError(
                              'Yazdırma penceresi engellendi. Popup iznini kontrol edin.'
                            );
                          }
                        }}
                        className={`${btnSecondary} ml-auto`}
                      >
                        <Printer className="w-3.5 h-3.5" /> Test Raporu Yazdır (PDF)
                      </button>
                    </div>
                    <dl className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 text-[11px]">
                      <div className="min-w-0">
                        <dt className="text-gray-400">Test Standı / Türü</dt>
                        <dd className="break-words font-semibold text-white">{rapor.test_standi}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-gray-400">Operatör</dt>
                        <dd className="break-words font-semibold text-white">
                          {rapor.operator || '—'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-gray-400">Ölçülen Voltaj</dt>
                        <dd className="font-semibold text-white">
                          {testOlcumDegeri(rapor.voltaj, 'V')}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-gray-400">Test Süresi</dt>
                        <dd className="font-semibold text-white">
                          {testOlcumDegeri(rapor.sure_dk, 'dk')}
                        </dd>
                      </div>
                      {rapor.aciklama && (
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-gray-400">Açıklama / Not</dt>
                          <dd className="whitespace-pre-wrap break-words text-gray-200">
                            {rapor.aciklama}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </article>
                );
              })}
            </section>

            {history && history.kayitlar.length > 0 && (
              <section className="space-y-2.5">
                <h4 className="flex items-center gap-1.5 text-xs font-black text-white">
                  <History className="w-4 h-4 text-[#2ED9A0]" /> Servis Geçmişi Zaman Tüneli
                </h4>
                <div className="space-y-2.5">
                  {history.kayitlar.map((entry, index) => (
                    <article
                      key={`${entry.id}-${index}`}
                      className="min-w-0 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3.5"
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-black text-white">#{index + 1}</span>
                        <span className="font-mono text-sky-300 break-all">{entry.trackingCode || '—'}</span>
                        <Badge tone={entry.tamamlandi ? 'green' : 'amber'}>
                          {entry.statusLabel || (entry.tamamlandi ? 'Teslim Edildi' : 'Serviste')}
                        </Badge>
                      </div>
                      <dl className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 text-[11px]">
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-gray-400">Geliş ve Teslim Tarihi</dt>
                          <dd className="font-semibold text-white">
                            {formatDate(entry.receivedDate)}
                            {' → '}
                            {entry.deliveredDate
                              ? formatDate(entry.deliveredDate)
                              : 'Henüz teslim edilmedi'}
                          </dd>
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-gray-400">Arıza / Şikayet Notu</dt>
                          <dd className="whitespace-pre-wrap break-words text-gray-200">
                            {entry.complaint || '—'}
                          </dd>
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-gray-400">Yapılan İşlemler ve Değişen Parçalar</dt>
                          <dd className="whitespace-pre-wrap break-words text-gray-200">
                            {entry.replacedParts || '—'}
                          </dd>
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-gray-400">İşlemi Yapan / Teslim Eden Personel</dt>
                          <dd className="break-words text-gray-200">{entry.technician || '—'}</dd>
                        </div>
                      </dl>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </Modal>

      <CihazSiciliOnizlemeModal
        open={onizlemeAcik}
        rapor={rapor}
        data={{ device: device as StokCihaz, info, history }}
        editorName={getCurrentUser()?.fullName?.trim() || 'EWATT Teknik Servis'}
        receiverName={musteri}
        onClose={() => setOnizlemeAcik(false)}
      />
    </>
  );
};