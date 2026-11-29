import React, { useEffect, useState } from 'react';
import { DeviceRecord, DeviceStatus, ActiveTab } from '../types';
import { createWhatsAppUrl, getCustomerTrackingUrl, getDeviceDisplayName, formatEkleyen } from '../storage';
import {
  promptPushSlidedown,
  getPushPermissionState,
  onPushPermissionChange,
  isIOS,
  isStandalonePWA,
  IOS_INSTALL_HINT,
} from '../notifications';
import type { PushPermissionState } from '../notifications';
import { formatDateTR } from '../utils/dateFormat';
import { 
  Inbox, 
  Search, 
  Activity, 
  CheckCircle, 
  PackageCheck, 
  MessageSquareShare, 
  ExternalLink, 
  Copy, 
  Calendar, 
  ArrowRight,
  Plus,
  Wrench,
  AlertCircle,
  ShieldCheck,
  Package,
  FileText,
  Printer,
  RefreshCw,
  Bell,
  BellRing,
  BellOff,
  Smartphone
} from 'lucide-react';

interface PanelProps {
  devices: DeviceRecord[];
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenNewRecordModal: () => void;
  onOpenCustomerPreview: (device: DeviceRecord) => void;
  onOpenReceipt: (device: DeviceRecord) => void;
  onUpdateStatus: (deviceId: string, status: DeviceStatus) => void;
  onShowToast: (text: string, type?: 'success' | 'info' | 'error') => void;
  isLoading?: boolean;
  error?: string | null;
  lastChecked?: string;
  onRefresh?: () => void;
}

const STATUS_ITEMS: { status: DeviceStatus; icon: React.ReactNode; color: string }[] = [
  { status: 'Teslim Alındı', icon: <Inbox className="w-5 h-5 text-[#0090D9]" />, color: 'text-[#0090D9]' },
  { status: 'Bakılıyor', icon: <Search className="w-5 h-5 text-[#5EBE2F]" />, color: 'text-[#5EBE2F]' },
  { status: 'Test Ediliyor', icon: <Activity className="w-5 h-5 text-[#0090D9]" />, color: 'text-[#0090D9]' },
  { status: 'Teslime Hazır', icon: <CheckCircle className="w-5 h-5 text-[#5EBE2F]" />, color: 'text-[#5EBE2F]' },
  { status: 'Teslim Edildi', icon: <PackageCheck className="w-5 h-5 text-[#2B2B2B]" />, color: 'text-[#2B2B2B]' },
];

export const Panel: React.FC<PanelProps> = ({
  devices,
  onNavigateTab,
  onOpenNewRecordModal,
  onOpenCustomerPreview,
  onOpenReceipt,
  onUpdateStatus,
  onShowToast,
  isLoading = false,
  error = null,
  lastChecked = '',
  onRefresh,
}) => {
  const getCount = (st: DeviceStatus) => devices.filter((d) => d.status === st).length;

  /* ---------------- BİLDİRİM İZNİ ---------------- */
  const [pushState, setPushState] = useState<PushPermissionState>(() =>
    getPushPermissionState()
  );
  const [pushBusy, setPushBusy] = useState(false);

  // İzin durumu değişince (kullanıcı izin verince/reddedince) kartı güncelle.
  useEffect(() => {
    setPushState(getPushPermissionState());
    return onPushPermissionChange(setPushState);
  }, []);

  // iPhone/iPad'de Safari sekmesi ise web push çalışmaz: Ana Ekrana Ekle uyarısı.
  const needsIOSInstall = isIOS() && !isStandalonePWA();

  const handleEnablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const result = await promptPushSlidedown();

      switch (result.status) {
        case 'granted':
          setPushState('granted');
          onShowToast('Bildirimler açık! Yeni siparişlerde haber alacaksınız.', 'success');
          break;
        case 'prompted':
          setPushState(getPushPermissionState());
          onShowToast('İzin penceresi açıldı. Lütfen "İzin Ver" seçeneğine dokunun.', 'info');
          break;
        case 'denied':
          setPushState('denied');
          onShowToast(
            'Bildirim izni engellenmiş. Tarayıcı site ayarlarından bildirimlere izin vermelisiniz.',
            'error'
          );
          break;
        case 'ios-needs-install':
          onShowToast(IOS_INSTALL_HINT, 'info');
          break;
        case 'unconfigured':
          onShowToast('Bildirim sistemi yapılandırılmamış (OneSignal App ID eksik).', 'error');
          break;
        case 'unsupported':
          onShowToast(
            'Bu tarayıcı/cihaz web bildirimlerini desteklemiyor. iPhone için iOS 16.4+ ve "Ana Ekrana Ekle" gerekir.',
            'error'
          );
          break;
        case 'error':
          onShowToast(`Bildirim izni istenemedi: ${result.error}`, 'error');
          break;
      }
    } finally {
      setPushBusy(false);
    }
  };

  const pushDescription =
    pushState === 'granted'
      ? 'Bildirimler açık. Yeni siparişlerde bu cihaz bildirim ve zil sesi alır.'
      : pushState === 'denied'
        ? 'Bildirim izni engellenmiş. Tarayıcı site ayarlarından izin verin.'
        : pushState === 'unsupported'
          ? 'Bu tarayıcı web bildirimlerini desteklemiyor.'
          : pushState === 'unconfigured'
            ? 'Bildirim sistemi yapılandırılmamış (App ID eksik).'
            : 'Yeni sipariş bildirimlerini ve zil sesini bu cihazda almak için izin verin.';

  const handleCopyLink = (d: DeviceRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    const url = getCustomerTrackingUrl(d.trackingCode);
    navigator.clipboard.writeText(url);
    onShowToast(`${d.fullName} için takip linki kopyalandı!`, 'success');
  };

  const handleWhatsApp = (d: DeviceRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    const displayName = getDeviceDisplayName(d);
    const waUrl = createWhatsAppUrl(d.phone, d.trackingCode, d.fullName, displayName);
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    onShowToast(`WhatsApp yönlendiriliyor: ${d.fullName}`, 'info');
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Supabase Canlı Durum & Son Kontrol Barı */}
      <div className="neon-glow-card p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
        {/* Görsel olarak gizli; kod ve Supabase akışı korunur. */}
        <div className="hidden items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-[#2ED9A0] animate-pulse shrink-0"></span>
          <div>
            <div className="text-xs font-black text-[#2ED9A0] uppercase tracking-wider">
              Supabase Canlı Veritabanı Aktif
            </div>
            <div className="text-xs text-gray-400 mt-0.5">
              Cihazlar, müşteriler ve montaj kayıtları anlık senkronize
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-xs">
          {lastChecked && (
            <span className="hidden text-gray-400 font-medium">Son Kontrol: {lastChecked}</span>
          )}
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isLoading}
              title="Yenile"
              className="px-3 py-1.5 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 text-[#2D9CDB] flex items-center gap-1.5 font-bold cursor-pointer transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#2ED9A0]' : ''}`} />
              <span>Yenile</span>
            </button>
          )}
        </div>
      </div>

      {/* Bildirim İzni Kartı — "Bildirimleri Aç" butonu */}
      <div className="neon-glow-card p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
              pushState === 'granted'
                ? 'bg-[#2ED9A0]/15 border-[#2ED9A0]/40 text-[#2ED9A0]'
                : pushState === 'denied'
                  ? 'bg-red-500/15 border-red-500/40 text-red-300'
                  : 'bg-[#2D9CDB]/15 border-[#2D9CDB]/40 text-[#2D9CDB]'
            }`}
          >
            {pushState === 'granted' ? (
              <BellRing className="w-5 h-5" />
            ) : pushState === 'denied' ? (
              <BellOff className="w-5 h-5" />
            ) : (
              <Bell className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0">
            <div className="text-sm font-black text-white">Telefon / Cihaz Bildirimleri</div>
            <div className="text-xs text-gray-400 mt-0.5">{pushDescription}</div>

            {needsIOSInstall && (
              <div className="mt-2 text-[11px] leading-relaxed text-[#2ED9A0] bg-[#2ED9A0]/10 border border-[#2ED9A0]/30 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                <Smartphone className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>{IOS_INSTALL_HINT}</span>
              </div>
            )}
          </div>
        </div>

        {pushState !== 'granted' && (
          <button
            onClick={handleEnablePush}
            disabled={pushBusy || pushState === 'unconfigured' || pushState === 'unsupported'}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2D9CDB] hover:bg-[#2486be] text-white font-black text-sm transition-all shadow-md shadow-[#2D9CDB]/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            <Bell className="w-4 h-4" />
            <span>
              {pushBusy
                ? 'Açılıyor…'
                : needsIOSInstall
                  ? 'Nasıl Açılır?'
                  : 'Bildirimleri Aç'}
            </span>
          </button>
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

      {/* SADECE 5 TEMEL CİHAZ DURUMU SAYILARI */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {STATUS_ITEMS.map((item) => {
          const count = getCount(item.status);
          return (
            <div
              key={item.status}
              className="neon-glow-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-bold text-gray-300 uppercase tracking-wider min-w-0 break-words">
                  {item.status}
                </span>
                <div className="w-8 h-8 rounded-lg bg-[#0e1b33] flex items-center justify-center border border-[#2D9CDB]/30 shrink-0">
                  {item.icon}
                </div>
              </div>
              <div className="text-3xl font-black text-white tabular-nums">
                {count}
              </div>
            </div>
          );
        })}
      </div>

      {/* SERVİSTEKİ CİHAZLAR LİSTESİ */}
      <div className="neon-glow-card rounded-2xl p-6 sm:p-7 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#2D9CDB]/20">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <Wrench className="w-6 h-6 text-[#2ED9A0]" />
              <span>Teknik Servisteki Cihazlar</span>
            </h2>
            <p className="text-sm text-gray-300 mt-0.5">
              Toplam <span className="font-bold text-[#2ED9A0]">{devices.length}</span> kayıtlı cihaz bulunmaktadır.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onNavigateTab('cihaz_takip')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#2D9CDB]/40 hover:bg-[#0e1b33] text-gray-200 font-bold text-sm transition-colors cursor-pointer"
            >
              <span>Cihaz Takibi</span>
              <ArrowRight className="w-4 h-4 text-[#2ED9A0]" />
            </button>
            <button
              onClick={onOpenNewRecordModal}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-black text-sm rounded-xl transition-all shadow-md shadow-[#5EBE2F]/20 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Yeni Cihaz Kaydı</span>
            </button>
          </div>
        </div>

        {devices.length === 0 ? (
          <div className="py-12 text-center">
            <Wrench className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white">Serviste Cihaz Yok</h3>
            <p className="text-sm text-gray-400 max-w-sm mx-auto mt-1 mb-5">
              Teknik servise gelen yeni bir cihaz kaydı ekleyebilirsiniz.
            </p>
            <button
              onClick={onOpenNewRecordModal}
              className="px-6 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-bold rounded-xl text-sm transition-colors cursor-pointer"
            >
              Yeni Cihaz Kaydı Ekle
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#2D9CDB]/15 mt-3">
            {devices.map((device) => {
              const isReady = device.status === 'Teslime Hazır';
              const isDelivered = device.status === 'Teslim Edildi';

              return (
                <div
                  key={device.id}
                  className="py-4 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#0e1b33]/60 -mx-3 px-3 rounded-xl transition-colors"
                >
                  {/* Cihaz ve Müşteri Bilgisi */}
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-black text-white">
                        {device.fullName}
                      </span>
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-[#0e1b33] text-gray-200 border border-[#2D9CDB]/40">
                        {device.trackingCode}
                      </span>
                      {/* Cihaz Durumu Rozeti */}
                      <span
                        className={`text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${
                          isReady || isDelivered
                            ? 'bg-[#2ED9A0]/15 text-[#2ED9A0] border-[#2ED9A0]/40'
                            : 'bg-[#2D9CDB]/15 text-[#2D9CDB] border-[#2D9CDB]/40'
                        }`}
                      >
                        {device.status}
                      </span>
                      {/* Garanti Durumu Rozeti */}
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                          device.warrantyStatus === 'Garanti Kapsamında'
                            ? 'bg-[#2ED9A0]/15 text-[#2ED9A0] border-[#2ED9A0]/40'
                            : device.warrantyStatus === 'Garanti Dışı'
                            ? 'bg-slate-700/60 text-gray-200 border-slate-600'
                            : 'bg-[#2D9CDB]/15 text-[#2D9CDB] border-[#2D9CDB]/40'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>{device.warrantyStatus || 'Garanti Kapsamında'}</span>
                      </span>

                      {/* Ücret Tutarı Rozeti */}
                      {device.warrantyStatus === 'Ücretli' && device.feeAmount !== undefined && device.feeAmount > 0 && (
                        <span className="text-xs font-black px-2 py-0.5 rounded-full bg-[#0090D9]/25 text-[#2ED9A0] border border-[#2ED9A0]/50 flex items-center gap-1">
                          <span>Ücret: {device.feeAmount} ₺</span>
                        </span>
                      )}
                    </div>

                    <p className="text-base font-bold text-gray-200">
                      {getDeviceDisplayName(device)}
                    </p>

                    <div className="text-xs text-gray-300 space-y-0.5">
                      <p className="flex items-center gap-1.5 font-medium">
                        <AlertCircle className="w-3.5 h-3.5 text-[#2D9CDB] shrink-0" />
                        <span>Arıza: <strong className="text-white">{device.complaint}</strong></span>
                      </p>
                      {device.replacedParts && device.replacedParts.trim() && (
                        <p className="flex items-center gap-1.5 text-gray-200 font-semibold">
                          <Package className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0" />
                          <span>Değişen: {device.replacedParts}</span>
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-gray-400 pt-0.5">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0" />
                          <span>Teslim: {formatDateTR(device.receivedDate)}</span>
                        </span>
                        {device.deliveredDate && (
                          <span className="flex items-center gap-1 text-[#2D9CDB] font-medium">
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span>Teslim Edildi: {formatDateTR(device.deliveredDate)}</span>
                          </span>
                        )}
                        <span>· Tel: {device.phone}</span>
                      </div>
                      <div className="text-[11px] text-gray-400 font-medium pt-0.5">
                        {formatEkleyen(device.createdByName || device.createdBy || (device as any).created_by, device.createdAt)}
                      </div>
                    </div>
                  </div>

                  {/* Durum Seçici ve Butonlar */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={device.status}
                      onChange={(e) => onUpdateStatus(device.id, e.target.value as DeviceStatus)}
                      className="px-3 py-2 rounded-xl text-xs sm:text-sm font-bold border border-slate-700 bg-[#0e1b33] text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] cursor-pointer"
                    >
                      <option value="Teslim Alındı">Teslim Alındı</option>
                      <option value="Bakılıyor">Bakılıyor</option>
                      <option value="Test Ediliyor">Test Ediliyor</option>
                      <option value="Teslime Hazır">Teslime Hazır</option>
                      <option value="Teslim Edildi">Teslim Edildi</option>
                    </select>

                    {/* Fiş Butonu */}
                    {device.status === 'Teslim Alındı' ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenReceipt(device);
                        }}
                        title="Teslim Alındı Fişi Oluştur"
                        className="flex items-center gap-1.5 px-3 py-2 bg-[#0090D9] hover:bg-[#007bb8] text-white text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Fiş</span>
                      </button>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenReceipt(device);
                        }}
                        title="Teknik Servis Teslim Fişi Yazdır"
                        className="flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-700 hover:bg-[#0e1b33] text-gray-200 text-xs font-bold transition-colors cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#2D9CDB]" />
                        <span>Fiş</span>
                      </button>
                    )}

                    {/* WhatsApp Butonu */}
                    <button
                      onClick={(e) => handleWhatsApp(device, e)}
                      title="WhatsApp ile Canlı Takip Mesajı Gönder"
                      className="flex items-center gap-1.5 px-4 py-2 bg-[#5EBE2F] hover:bg-[#4fa327] text-white text-xs sm:text-sm font-bold rounded-xl transition-all shadow-xs cursor-pointer"
                    >
                      <MessageSquareShare className="w-4 h-4" />
                      <span>WhatsApp ile Gönder</span>
                    </button>

                    {/* Copy Link */}
                    <button
                      onClick={(e) => handleCopyLink(device, e)}
                      title="Takip Linkini Kopyala"
                      className="p-2 rounded-xl border border-slate-700 hover:bg-[#0e1b33] text-gray-200 transition-colors cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                    </button>

                    {/* Customer View */}
                    <button
                      onClick={() => onOpenCustomerPreview(device)}
                      title="Müşteri Takip Sayfasını Aç"
                      className="flex items-center gap-1 px-3 py-2 rounded-xl border border-[#2D9CDB]/40 hover:bg-[#2D9CDB]/15 text-[#2D9CDB] text-xs font-bold transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Müşteri Linki</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
