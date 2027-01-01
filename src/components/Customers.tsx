import React, { useState } from 'react';
import { DeviceRecord } from '../types';
import { createWhatsAppUrl, getCustomerTrackingUrl, getDeviceDisplayName, formatEkleyen } from '../storage';
import { getCargoTrackingUrl } from '../lib/cargoCompanies';
import { formatDateTR } from '../utils/dateFormat';
import { normalizeSerialSearch } from '../utils/serialNormalize';
import { 
  Search, 
  Edit3, 
  Trash2, 
  MessageSquareShare, 
  Copy, 
  ExternalLink, 
  Phone, 
  Zap, 
  Calendar, 
  AlertCircle, 
  Filter,
  Wrench,
  ShieldCheck,
  Package,
  Truck,
  FileText,
  Printer,
  RefreshCw
} from 'lucide-react';

interface CustomersProps {
  devices: DeviceRecord[];
  onOpenNewRecordModal: () => void;
  onEditDevice: (device: DeviceRecord) => void;
  onDeleteDevice: (deviceId: string) => void;
  onOpenCustomerPreview: (device: DeviceRecord) => void;
  onOpenReceipt: (device: DeviceRecord) => void;
  onOpenCargoModal: (device: DeviceRecord) => void;
  onShowToast: (text: string, type?: 'success' | 'info' | 'error') => void;
  isLoading?: boolean;
  error?: string | null;
  lastChecked?: string;
  onRefresh?: () => void;
  /** Yönetici mi? false ise Düzenle/Sil butonları gösterilmez. */
  canManage?: boolean;
}

const STATUS_FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'Tümü' },
  { id: 'Teslim Alındı', label: 'Teslim Alındı' },
  { id: 'Bakılıyor', label: 'Bakılıyor' },
  { id: 'Test Ediliyor', label: 'Test Ediliyor' },
  { id: 'Teslime Hazır', label: 'Teslime Hazır' },
  { id: 'Kargoda', label: 'Kargoda' },
  { id: 'Teslim Edildi', label: 'Teslim Edildi' },
];

export const Customers: React.FC<CustomersProps> = ({
  devices,
  onOpenNewRecordModal,
  onEditDevice,
  onDeleteDevice,
  onOpenCustomerPreview,
  onOpenReceipt,
  onOpenCargoModal,
  onShowToast,
  isLoading = false,
  error = null,
  lastChecked = '',
  onRefresh,
  canManage = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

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

  const normalize = (deger: unknown) =>
    String(deger ?? '').toLocaleLowerCase('tr-TR').trim();
  const sadeleştir = (deger: unknown) =>
    normalize(deger)
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]/g, '');

  const filteredDevices = devices.filter((d) => {
    const query = normalize(searchQuery);
    const sadeQuery = sadeleştir(searchQuery);
    const displayName = getDeviceDisplayName(d);
    // Seri no bazı kayıtlarda `serialNumber` anahtarıyla da gelebilir.
    const seriNo = d.seriNo || (d as any).serialNumber || '';
    const eslesir = (alan: unknown) =>
      normalize(alan).includes(query) ||
      (sadeQuery.length > 0 && sadeleştir(alan).includes(sadeQuery));
    const matchesSearch =
      eslesir(d.fullName) ||
      eslesir(d.phone) ||
      eslesir(displayName) ||
      eslesir(seriNo) ||
      eslesir(d.complaint) ||
      eslesir(d.replacedParts) ||
      eslesir(d.warrantyStatus) ||
      eslesir(d.trackingCode);

    const matchesStatus = statusFilter === 'all' || d.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Top Bar: Başlık, Supabase Durumu ve Yeni Cihaz Kaydı Butonu */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 neon-glow-card p-6 rounded-2xl shadow-xl">
        <div>
          {/* Görsel olarak gizli; veri akışı korunur. */}
          <div className="hidden items-center gap-2 mb-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2ED9A0] animate-pulse"></span>
            <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider">
              Supabase `customers` & `devices` Canlı Bağlı
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-2.5">
            <Wrench className="w-7 h-7 text-[#2ED9A0]" />
            <span>Müşteriler & Cihaz Kayıtları</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-300 mt-1 flex flex-wrap items-center gap-2">
            <span>Bize gelen cihazlar, müşteri arıza bildirimleri ve servis durumları</span>
            {lastChecked && (
              <span className="hidden">
                <span className="text-gray-600">•</span>
                <span className="text-gray-400 font-medium">Son Kontrol: {lastChecked}</span>
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isLoading}
              title="Yenile"
              className="p-2.5 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 text-[#2D9CDB] cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-5 h-5 ${isLoading ? 'animate-spin text-[#2ED9A0]' : ''}`} />
            </button>
          )}
          {/* "+ Yeni Cihaz Kaydı" yalnızca üst menüde (Header) bulunur; burada tekrarlanmaz. */}
        </div>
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

      {/* Arama ve Filtreler */}
      <div className="neon-glow-card p-4 sm:p-5 rounded-2xl shadow-lg space-y-3">
        <div className="relative">
          <Search className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(normalizeSerialSearch(e.target.value))}
            placeholder="Servis takip kodu (EWT-...), seri no (EWA-...), müşteri adı, telefon veya cihaz ara..."
            className="w-full pl-11 pr-4 py-3 bg-[#0e1b33] focus:bg-[#10203d] rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-medium text-white transition-colors"
          />
        </div>

        {/* 5 Cihaz Durumu Filtre Butonları */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-[#2D9CDB]/20">
          <span className="font-bold text-gray-400 uppercase text-xs shrink-0 mr-1">
            Durum:
          </span>
          {STATUS_FILTERS.map((tab) => {
            const isSelected = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all whitespace-nowrap cursor-pointer border ${
                  isSelected
                    ? 'bg-[#2ED9A0] text-slate-950 border-[#2ED9A0] shadow-xs'
                    : 'ewatt-tab-inactive bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sayım Özeti */}
      <div className="flex items-center justify-between text-xs sm:text-sm text-gray-300 font-semibold px-2">
        <span>Toplam {filteredDevices.length} cihaz kaydı listeleniyor</span>
        {(searchQuery || statusFilter !== 'all') && (
          <button
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
            }}
            className="text-[#2ED9A0] font-bold hover:underline cursor-pointer"
          >
            Filtreleri Temizle
          </button>
        )}
      </div>

      {/* CİHAZ KARTLARI */}
      {filteredDevices.length === 0 ? (
        <div className="neon-glow-card rounded-2xl p-12 text-center">
          <Filter className="w-12 h-12 text-gray-500 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-white">Cihaz Bulunamadı</h3>
          <p className="text-sm text-gray-400 mt-1 mb-5">
            Arama veya filtre kriterlerinize uygun kayıt bulunamadı.
          </p>
          <button
            onClick={onOpenNewRecordModal}
            className="px-6 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-bold rounded-xl text-sm transition-colors cursor-pointer"
          >
            Yeni Cihaz Kaydı Ekle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredDevices.map((d) => {
            const isReady = d.status === 'Teslime Hazır';
            const isDelivered = d.status === 'Teslim Edildi';

            return (
              <div
                key={d.id}
                className="neon-glow-card rounded-2xl p-5 sm:p-6 shadow-lg"
              >
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#2D9CDB]/20">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-black text-white">
                      {d.fullName}
                    </h2>
                    <span className="font-mono text-xs font-bold px-2.5 py-1 bg-[#0e1b33] text-gray-200 rounded-lg border border-[#2D9CDB]/40">
                      {d.trackingCode}
                    </span>
                    {/* Durum Rozeti */}
                    <span
                      className={`text-xs font-extrabold uppercase px-3 py-1 rounded-full border ${
                        isReady || isDelivered
                          ? 'bg-[#2ED9A0]/15 text-[#2ED9A0] border-[#2ED9A0]/40'
                          : 'bg-[#2D9CDB]/15 text-[#2D9CDB] border-[#2D9CDB]/40'
                      }`}
                    >
                      {d.status}
                    </span>
                    {/* Kargo Bilgisi Rozeti */}
                    {d.cargoCompany && d.cargoTrackingNo && (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full border border-[#2D9CDB]/40 bg-[#2D9CDB]/15 text-[#2D9CDB] flex items-center gap-1">
                        <Truck className="w-3 h-3" />
                        <span>{d.cargoCompany} · {d.cargoTrackingNo}</span>
                      </span>
                    )}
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
                  </div>

                  {/* Düzenle / Sil — sadece yönetici */}
                  {canManage && (
                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                      <button
                        onClick={() => onEditDevice(d)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0e1b33] hover:bg-[#152a4e] text-gray-200 text-xs sm:text-sm font-bold transition-colors cursor-pointer border border-[#2D9CDB]/40"
                      >
                        <Edit3 className="w-4 h-4 text-[#2D9CDB]" />
                        <span>Düzenle</span>
                      </button>

                      <button
                        onClick={() => {
                          if (window.confirm('Emin misin? Bu işlem geri alınamaz')) {
                            onDeleteDevice(d.id);
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0e1b33] hover:bg-red-950/40 text-gray-300 hover:text-red-400 text-xs sm:text-sm font-bold transition-colors cursor-pointer border border-slate-700 hover:border-red-500/40"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Sil</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Cihaz ve Şikayet Bilgileri */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-3 text-sm">
                  <div className="space-y-3">
                    <div className="flex items-start gap-2.5">
                      <Zap className="w-5 h-5 text-[#2ED9A0] shrink-0 mt-0.5" />
                      <div>
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
                          Cihaz & Model
                        </span>
                        <p className="font-bold text-white text-base">
                          {getDeviceDisplayName(d)}
                        </p>
                      </div>
                    </div>

                    {/* a) Müşterinin Söylediği Arıza */}
                    <div className="flex items-start gap-2.5 bg-[#0e1b33] p-3 rounded-xl border border-slate-700/60">
                      <AlertCircle className="w-4 h-4 text-[#2D9CDB] shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-0.5">
                          Müşterinin Söylediği Arıza
                        </span>
                        <p className="font-medium text-gray-200">
                          {d.complaint}
                        </p>
                      </div>
                    </div>

                    {/* b) Bizim Değiştirdiğimiz Parçalar (BİZ dolduracağız) */}
                    <div className="flex items-start gap-2.5 bg-[#0e1b33] p-3 rounded-xl border border-slate-700/60">
                      <Package className="w-4 h-4 text-[#2ED9A0] shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-0.5">
                          Bizim Değiştirdiğimiz Parçalar
                        </span>
                        {d.replacedParts && d.replacedParts.trim() ? (
                          <p className="font-bold text-white">
                            {d.replacedParts}
                          </p>
                        ) : (
                          <p className="text-xs text-gray-400 italic">
                            Henüz değişen parça girilmedi (cihaz yapılırken düzenle ile eklenebilir)
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-start gap-2.5">
                      <Phone className="w-5 h-5 text-[#2D9CDB] shrink-0 mt-0.5" />
                      <div>
                        <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
                          Telefon
                        </span>
                        <a
                          href={`tel:${d.phone.replace(/\s+/g, '')}`}
                          className="font-bold text-white hover:text-[#2ED9A0]"
                        >
                          {d.phone}
                        </a>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className="flex items-start gap-2 bg-[#0e1b33] p-2 rounded-lg border border-slate-700/60">
                        <Calendar className="w-4 h-4 text-[#2ED9A0] shrink-0 mt-0.5" />
                        <div>
                          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                            Teslim Alınma
                          </span>
                          <span className="font-bold text-white text-xs sm:text-sm">
                            {formatDateTR(d.receivedDate)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-start gap-2 bg-[#0e1b33] p-2 rounded-lg border border-slate-700/60">
                        <Calendar className="w-4 h-4 text-[#2D9CDB] shrink-0 mt-0.5" />
                        <div>
                          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                            Teslim Edildi
                          </span>
                          <span className="font-bold text-white text-xs sm:text-sm">
                            {d.deliveredDate ? formatDateTR(d.deliveredDate) : '-'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Footer: WhatsApp, Fiş Yazdır/Oluştur, Copy, Customer View */}
                <div className="pt-3 border-t border-[#2D9CDB]/20 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleWhatsApp(d)}
                      className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-sm rounded-xl transition-all shadow-md shadow-[#5EBE2F]/20 cursor-pointer"
                    >
                      <MessageSquareShare className="w-4 h-4" />
                      <span>WhatsApp ile Gönder</span>
                    </button>

                    {/* "Kargoya Ver" - yalnızca Teslime Hazır kayıtlarda */}
                    {d.status === 'Teslime Hazır' && (
                      <button
                        onClick={() => onOpenCargoModal(d)}
                        className="flex items-center justify-center gap-2 px-4 py-2.5 bg-[#2D9CDB] hover:bg-[#2487c0] active:bg-[#1f78ad] text-white font-black text-sm rounded-xl transition-all shadow-md shadow-[#2D9CDB]/20 cursor-pointer"
                      >
                        <Truck className="w-4 h-4" />
                        <span>Kargoya Ver</span>
                      </button>
                    )}

                    {/* FİŞ BUTONU */}
                    {d.status === 'Teslim Alındı' ? (
                      <button
                        onClick={() => onOpenReceipt(d)}
                        className="flex items-center gap-1.5 px-4 py-2.5 bg-[#0090D9] hover:bg-[#007bb8] text-white font-black text-xs sm:text-sm rounded-xl transition-all shadow-xs cursor-pointer"
                        title="Teslim Alındı Fişi Oluştur ve Yazdır"
                      >
                        <FileText className="w-4 h-4" />
                        <span>Fiş Oluştur</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => onOpenReceipt(d)}
                        className="flex items-center gap-1.5 px-3 py-2.5 bg-[#0e1b33] hover:bg-[#152a4e] text-gray-200 font-bold text-xs sm:text-sm rounded-xl transition-colors cursor-pointer border border-slate-700"
                        title="Teknik Servis Teslim Fişi Yazdır"
                      >
                        <Printer className="w-4 h-4 text-[#2D9CDB]" />
                        <span>Fiş Yazdır</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <button
                      onClick={() => handleCopyLink(d)}
                      title={
                        d.cargoCompany && d.cargoTrackingNo
                          ? `${d.cargoCompany} sitesini aç`
                          : 'Müşteri takip linkini kopyala'
                      }
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-3 py-2.5 bg-[#0e1b33] hover:bg-[#152a4e] text-gray-200 font-bold text-xs sm:text-sm rounded-xl transition-colors cursor-pointer border border-slate-700"
                    >
                      <Copy className="w-4 h-4 text-gray-400" />
                      <span>Takip Linki</span>
                    </button>

                    <button
                      onClick={() => onOpenCustomerPreview(d)}
                      className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-3 py-2.5 border border-[#2D9CDB]/40 hover:bg-[#2D9CDB]/15 text-[#2D9CDB] font-bold text-xs sm:text-sm rounded-xl transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Müşteri Linki</span>
                    </button>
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
          })}
        </div>
      )}
    </div>
  );
};
