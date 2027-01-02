import React, { useEffect, useState } from 'react';
import { DeviceRecord, DeviceStatus } from '../types';
import { createWhatsAppUrl, getCustomerTrackingUrl, getDeviceDisplayName, formatEkleyen } from '../storage';
import { getCargoTrackingUrl } from '../lib/cargoCompanies';
import { formatDateTR } from '../utils/dateFormat';
import { 
  Wrench, 
  MessageSquareShare, 
  Copy, 
  ExternalLink, 
  Calendar, 
  AlertCircle,
  Zap,
  Filter,
  ShieldCheck,
  Package,
  Truck,
  FileText,
  Printer,
  RefreshCw
} from 'lucide-react';

interface DeviceTrackingProps {
  devices: DeviceRecord[];
  onUpdateStatus: (deviceId: string, status: DeviceStatus) => void;
  onOpenCustomerPreview: (device: DeviceRecord) => void;
  onOpenReceipt: (device: DeviceRecord) => void;
  onOpenCargoModal: (device: DeviceRecord) => void;
  onShowToast: (text: string, type?: 'success' | 'info' | 'error') => void;
  isLoading?: boolean;
  error?: string | null;
  lastChecked?: string;
  onRefresh?: () => void;
  /** Toast'tan gelindiğinde ilgili cihaz kartına kaydırılacak kayıt. */
  focusDeviceId?: string | null;
  onFocusHandled?: () => void;
}

// SADECE BU 6 TANE CİHAZ DURUMU:
const STATUS_OPTIONS: DeviceStatus[] = [
  'Teslim Alındı',
  'Bakılıyor',
  'Test Ediliyor',
  'Teslime Hazır',
  'Kargoda',
  'Teslim Edildi',
];

export const DeviceTracking: React.FC<DeviceTrackingProps> = ({
  devices,
  onUpdateStatus,
  onOpenCustomerPreview,
  onOpenReceipt,
  onOpenCargoModal,
  onShowToast,
  isLoading = false,
  error = null,
  lastChecked = '',
  onRefresh,
  focusDeviceId = null,
  onFocusHandled,
}) => {
  const [selectedStatusTab, setSelectedStatusTab] = useState<string>('all');

  // Teslim bildirimine tıklandığında: filtreyi sıfırla ve ilgili karta kaydır.
  useEffect(() => {
    if (!focusDeviceId) return;
    setSelectedStatusTab('all');
    const timer = window.setTimeout(() => {
      document
        .getElementById(`device-card-${focusDeviceId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onFocusHandled?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusDeviceId, onFocusHandled]);

  const filteredDevices = devices.filter((d) => {
    return selectedStatusTab === 'all' || d.status === selectedStatusTab;
  });

  const handleStatusChange = (device: DeviceRecord, newStatus: DeviceStatus) => {
    // "Kargoda" durumuna yalnızca "Kargoya Ver" modalı ile geçilebilir.
    if (newStatus === 'Kargoda') {
      onShowToast(
        `${device.fullName} için "Kargoda" durumuna yalnızca "Kargoya Ver" butonu ile geçilebilir.`,
        'error'
      );
      return;
    }

    // "Teslime Hazır" seçildiğinde kargo modalı HER tıklamada açılır.
    // Cihaz zaten bu durumdaysa Supabase'e tekrar yazılmaz, sadece modal açılır.
    if (newStatus === 'Teslime Hazır') {
      onOpenCargoModal({ ...device, status: 'Teslime Hazır' });
      if (device.status !== newStatus) {
        onUpdateStatus(device.id, newStatus);
        onShowToast(
          `${device.fullName} cihazı durumu "${newStatus}" olarak güncellendi!`,
          'success'
        );
      }
      return;
    }

    if (device.status === newStatus) return;
    onUpdateStatus(device.id, newStatus);
    onShowToast(`${device.fullName} cihazı durumu "${newStatus}" olarak güncellendi!`, 'success');
  };

  const handleWhatsApp = (d: DeviceRecord) => {
    const displayName = getDeviceDisplayName(d);
    const waUrl = createWhatsAppUrl(
      d.phone,
      d.trackingCode,
      d.fullName,
      displayName,
      d.cargoCompany,
      d.cargoTrackingNo
    );
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    onShowToast(`WhatsApp yönlendiriliyor: ${d.fullName}`, 'info');
  };

  const handleCopyLink = (d: DeviceRecord) => {
    // Kargo bilgisi doluysa firmanın takip sayfasına yönlendir.
    const cargoUrl = getCargoTrackingUrl(d.cargoCompany, d.cargoTrackingNo);
    if (cargoUrl) {
      window.open(cargoUrl, '_blank', 'noopener,noreferrer');
      onShowToast(`${d.cargoCompany} sitesi açılıyor: ${d.cargoTrackingNo}`, 'info');
      return;
    }
    // Kargo bilgisi yoksa eski davranış: müşteri takip linkini kopyala.
    const url = getCustomerTrackingUrl(d.trackingCode);
    navigator.clipboard.writeText(url);
    onShowToast(`${d.fullName} için takip linki kopyalandı!`, 'success');
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Title Header: CİHAZ TAKİBİ & Supabase Durumu */}
      <div className="neon-glow-card p-6 rounded-2xl shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          {/* Görsel olarak gizli; cihaz sorgulama kodu korunur. */}
          <div className="hidden items-center gap-2 mb-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2ED9A0] animate-pulse"></span>
            <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider">
              Supabase `devices` Tablosu Canlı Bağlı
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-2.5">
            <Wrench className="w-7 h-7 text-[#2ED9A0]" />
            <span>Cihaz Takibi</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-300 mt-1 flex flex-wrap items-center gap-2">
            <span>Bize gelen cihazların anlık servis durumu: Teslim Alındı, Bakılıyor, Test Ediliyor, Teslime Hazır, Kargoda, Teslim Edildi</span>
            {lastChecked && (
              <span className="hidden">
                <span className="text-gray-600">•</span>
                <span className="text-gray-400 font-medium">Son Kontrol: {lastChecked}</span>
              </span>
            )}
          </p>
        </div>

        {onRefresh && (
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={onRefresh}
              disabled={isLoading}
              title="Yenile"
              className="px-3.5 py-2.5 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 text-[#2D9CDB] flex items-center gap-2 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#2ED9A0]' : ''}`} />
              <span>Yenile</span>
            </button>
          </div>
        )}
      </div>

      {/* Hata Mesajı Banner'ı */}
      {error && (
        <div
          style={{ display: /supabase/i.test(error || '') ? 'none' : undefined }}
          className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          {onRefresh && (
            <button
              onClick={onRefresh}
              className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
            >
              Tekrar Dene
            </button>
          )}
        </div>
      )}

      {/* 5 Cihaz Durumu Sekmeleri */}
      <div className="neon-glow-card flex items-center gap-2 overflow-x-auto no-scrollbar p-2.5 rounded-2xl shadow-lg">
        <button
          onClick={() => setSelectedStatusTab('all')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all whitespace-nowrap cursor-pointer ${
            selectedStatusTab === 'all'
              ? 'bg-[#2ED9A0] text-slate-950 shadow-md'
              : 'bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
          }`}
        >
          Tümü ({devices.length})
        </button>
        {STATUS_OPTIONS.map((st) => {
          const count = devices.filter((d) => d.status === st).length;
          const isSelected = selectedStatusTab === st;
          return (
            <button
              key={st}
              onClick={() => setSelectedStatusTab(st)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition-all whitespace-nowrap cursor-pointer border ${
                isSelected
                  ? 'bg-[#2ED9A0] text-slate-950 border-[#2ED9A0] shadow-md'
                  : 'bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
              }`}
            >
              <span>{st}</span>
              <span
                className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                  isSelected ? 'bg-slate-950 text-[#2ED9A0]' : 'bg-[#13233F] text-gray-300 border border-slate-600'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Cihaz Takip Kartları Listesi */}
      <div className="space-y-4">
        {filteredDevices.length === 0 ? (
          <div className="neon-glow-card rounded-2xl p-12 text-center">
            <Filter className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white">Bu Durumda Cihaz Yok</h3>
            <p className="text-sm text-gray-400 mt-1">
              Filtreleri değiştirerek diğer cihazları inceleyebilirsiniz.
            </p>
          </div>
        ) : (
          filteredDevices.map((d) => {
            return (
              <div
                key={d.id}
                id={`device-card-${d.id}`}
                data-device-id={d.id}
                className="neon-glow-card rounded-2xl p-5 sm:p-6 shadow-lg scroll-mt-24"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  {/* Sol: Cihaz ve Müşteri Bilgisi */}
                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xl sm:text-2xl font-black text-white">
                        {d.fullName}
                      </span>
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-md bg-[#0e1b33] text-gray-200 border border-[#2D9CDB]/40">
                        {d.trackingCode}
                      </span>
                      {/* Garanti Durumu Rozeti */}
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${
                          d.warrantyStatus === 'Garanti Kapsamında'
                            ? 'bg-[#2ED9A0]/15 text-[#2ED9A0] border-[#2ED9A0]/40'
                            : d.warrantyStatus === 'Garanti Dışı'
                            ? 'bg-slate-700/60 text-gray-200 border-slate-600'
                            : 'bg-[#2D9CDB]/15 text-[#2D9CDB] border-[#2D9CDB]/40'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>{d.warrantyStatus || 'Garanti Kapsamında'}</span>
                      </span>

                      {/* Ücret Tutarı Rozeti */}
                      {d.warrantyStatus === 'Ücretli' && d.feeAmount !== undefined && d.feeAmount > 0 && (
                        <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-[#0090D9]/25 text-[#2ED9A0] border border-[#2ED9A0]/50 flex items-center gap-1">
                          <span>Ücret: {d.feeAmount} ₺</span>
                        </span>
                      )}

                      <span className="text-xs font-semibold text-gray-400 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#2ED9A0]" />
                        <span>Teslim: {formatDateTR(d.receivedDate)}</span>
                      </span>
                      {d.deliveredDate && (
                        <span className="text-xs font-semibold text-gray-400 flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#2D9CDB]" />
                          <span>Teslim Edildi: {formatDateTR(d.deliveredDate)}</span>
                        </span>
                      )}
                      {d.cargoCompany && d.cargoTrackingNo && (
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#2D9CDB]/15 text-[#2D9CDB] border border-[#2D9CDB]/40 flex items-center gap-1">
                          <Truck className="w-3 h-3" />
                          <span>{d.cargoCompany} · {d.cargoTrackingNo}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-base font-bold text-gray-200 flex items-center gap-2">
                      <Zap className="w-4 h-4 text-[#2ED9A0]" />
                      <span>{getDeviceDisplayName(d)}</span>
                    </p>

                    <div className="space-y-1 text-xs sm:text-sm">
                      <p className="text-gray-300 flex items-start gap-1.5">
                        <AlertCircle className="w-4 h-4 text-[#2D9CDB] shrink-0 mt-0.5" />
                        <span>Müşterinin Söylediği Arıza: <strong className="text-white">{d.complaint}</strong></span>
                      </p>
                      <p className="text-gray-300 flex items-start gap-1.5">
                        <Wrench className="w-4 h-4 text-[#2ED9A0] shrink-0 mt-0.5" />
                        <span>Teknisyen: <strong className="text-white">{d.technician?.trim() || 'belirtilmemiş'}</strong></span>
                      </p>
                      {d.replacedParts && d.replacedParts.trim() && (
                        <p className="text-gray-300 flex items-start gap-1.5 font-medium">
                          <Package className="w-4 h-4 text-[#2ED9A0] shrink-0 mt-0.5" />
                          <span>Bizim Değiştirdiğimiz Parçalar: <strong className="text-white">{d.replacedParts}</strong></span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Orta: 5 STANDART DURUM BUTONLARI (Doğrudan tıklayarak durum değiştirme) */}
                  <div className="flex flex-col gap-1.5 shrink-0">
                    <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
                      Cihaz Durumu:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {STATUS_OPTIONS.map((st) => {
                        const isActive = d.status === st;
                        // "Kargoda" yalnızca "Kargoya Ver" modalı ile seçilebilir.
                        const isCargoLocked = st === 'Kargoda' && !isActive;
                        return (
                          <button
                            key={st}
                            onClick={() => handleStatusChange(d, st)}
                            disabled={isCargoLocked}
                            title={
                              isCargoLocked
                                ? 'Kargoda durumuna yalnızca "Kargoya Ver" butonu ile geçilebilir.'
                                : undefined
                            }
                            className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all border ${
                              isCargoLocked
                                ? 'bg-[#0e1b33] text-gray-500 border-slate-800 cursor-not-allowed opacity-60'
                                : isActive
                                ? st === 'Teslime Hazır' || st === 'Teslim Edildi'
                                  ? 'bg-[#2ED9A0] text-slate-950 border-[#2ED9A0] shadow-md font-black cursor-pointer'
                                  : 'bg-[#2D9CDB] text-white border-[#2D9CDB] shadow-md font-black cursor-pointer'
                                : 'bg-[#0e1b33] hover:bg-[#152a4e] text-gray-300 border-slate-700 cursor-pointer'
                            }`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sağ: WhatsApp, Fiş Yazdır, Takip ve Müşteri Linki */}
                  <div className="flex flex-wrap lg:flex-col items-stretch gap-2 shrink-0">
                    {/* "Kargoya Ver" - yalnızca Teslime Hazır kayıtlarda */}
                    {d.status === 'Teslime Hazır' && (
                      <button
                        onClick={() => onOpenCargoModal(d)}
                        className="flex-1 lg:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-[#2D9CDB] hover:bg-[#2487c0] text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md shadow-[#2D9CDB]/20 cursor-pointer"
                      >
                        <Truck className="w-4 h-4" />
                        <span>Kargoya Ver</span>
                      </button>
                    )}

                    <button
                      onClick={() => handleWhatsApp(d)}
                      className="flex-1 lg:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md shadow-[#5EBE2F]/20 cursor-pointer"
                    >
                      <MessageSquareShare className="w-4 h-4" />
                      <span>WhatsApp ile Gönder</span>
                    </button>

                    {/* Fiş Butonu */}
                    {d.status === 'Teslim Alındı' ? (
                      <button
                        onClick={() => onOpenReceipt(d)}
                        title="Teslim Alındı Fişi Oluştur"
                        className="flex-1 lg:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#0090D9] hover:bg-[#007bb8] text-white text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Fiş Oluştur</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => onOpenReceipt(d)}
                        title="Teknik Servis Teslim Fişi Yazdır"
                        className="flex-1 lg:flex-none flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#0e1b33] hover:bg-[#152a4e] text-gray-200 text-xs font-bold rounded-xl border border-slate-700 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#2D9CDB]" />
                        <span>Fiş Yazdır</span>
                      </button>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleCopyLink(d)}
                        title={
                          d.cargoCompany && d.cargoTrackingNo
                            ? `${d.cargoCompany} sitesini aç`
                            : 'Takip Linkini Kopyala'
                        }
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#0e1b33] hover:bg-[#152a4e] text-gray-200 font-semibold text-xs rounded-xl transition-colors cursor-pointer border border-slate-700"
                      >
                        <Copy className="w-3.5 h-3.5 text-gray-400" />
                        <span>Kopyala</span>
                      </button>

                      <button
                        onClick={() => onOpenCustomerPreview(d)}
                        title="Müşteri Takip Sayfasını Aç"
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 border border-[#2D9CDB]/40 hover:bg-[#2D9CDB]/15 text-[#2D9CDB] font-semibold text-xs rounded-xl transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Müşteri Linki</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Ekleyen Bilgisi - Her kartın en altına, küçük yazıyla: "Ekleyen: Yasin - 10.11.2026 21:45" */}
                <div className="pt-2 mt-2 border-t border-slate-700/60 flex items-center justify-between text-[11px] text-gray-400">
                  <span className="font-medium text-gray-400">
                    {formatEkleyen(d.createdByName || d.createdBy || (d as any).created_by, d.createdAt)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
