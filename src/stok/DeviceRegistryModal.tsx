import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, History } from 'lucide-react';
import { DEVICE_STATUS_LABELS, StokCihaz } from './types';
import { lookupServiceDeviceBySerial, type SerialLookupResult } from './stokApi';
import { lookupServiceHistoryBySerial, type ServiceHistorySummary } from './serviceHistory';
import { Badge, btnSecondary, formatDate, Modal, Spinner } from './ui';

/** Ham stok durum anahtarlarını sicil modalında okunur Türkçe etiketlere çevirir. */
const DURUM_ETIKETLERI: Record<string, string> = {
  ...DEVICE_STATUS_LABELS,
  hazir_stok: 'Hazır Stokta',
  musteride: 'Müşteride',
  serviste: 'Serviste',
  uretimde: 'Üretimde',
  kargoda: 'Kargoda',
  teslim_edildi: 'Teslim Edildi',
  duzeltildi: 'Düzeltilmiş',
  hurda: 'Hurda',
  kayip: 'Kayıp',
};

function durumEtiketi(value: string | null | undefined): string {
  if (!value?.trim()) return '—';
  const anahtar = value.trim().toLocaleLowerCase('tr-TR');
  return (
    DURUM_ETIKETLERI[anahtar] ||
    anahtar
      .split('_')
      .filter(Boolean)
      .map((kelime) => kelime.charAt(0).toLocaleUpperCase('tr-TR') + kelime.slice(1))
      .join(' ')
  );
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
}

/** Stok listesinden tek tıkla açılan, servis geçmişini de içeren cihaz sicili. */
export const DeviceRegistryModal: React.FC<Props> = ({ open, device, onClose }) => {
  const [info, setInfo] = useState<SerialLookupResult | null>(null);
  const [history, setHistory] = useState<ServiceHistorySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    const seriNo = device?.seri_no;
    if (!open || !seriNo) {
      setInfo(null);
      setHistory(null);
      setLoading(false);
      setHistoryError(false);
      return;
    }

    const istek = ++requestRef.current;
    setInfo(null);
    setHistory(null);
    setHistoryError(false);
    setLoading(true);

    void Promise.allSettled([
      lookupServiceDeviceBySerial(seriNo),
      lookupServiceHistoryBySerial(seriNo),
    ]).then(([infoResult, historyResult]) => {
      if (istek !== requestRef.current) return;
      if (infoResult.status === 'fulfilled') setInfo(infoResult.value);
      if (historyResult.status === 'fulfilled') {
        setHistory(historyResult.value);
      } else {
        setHistoryError(true);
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cihaz Sicili"
      subtitle={device?.seri_no ? `${device.seri_no} · Üretim, çıkış ve teknik servis geçmişi` : undefined}
      wide
      footer={
        <button onClick={onClose} className={btnSecondary}>
          Kapat
        </button>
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
                <Badge tone="blue">{durumEtiketi(info?.durum || device.durum)}</Badge>
              </OzetAlani>
            </dl>
          </section>

          <SicilDurumu history={history} loading={loading} error={historyError} />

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
  );
};
