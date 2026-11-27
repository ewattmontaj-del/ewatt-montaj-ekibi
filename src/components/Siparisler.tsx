import React, { useState, useEffect, useRef } from 'react';
import { 
  Plus, 
  Phone, 
  MapPin, 
  Box, 
  Calendar, 
  Truck, 
  FileText, 
  Clock, 
  CheckCircle2, 
  PlayCircle, 
  PackageCheck, 
  RefreshCw, 
  Trash2, 
  XCircle,
  ExternalLink,
  Wrench,
  ShieldCheck,
  Check,
  Bell,
  Mail,
  AlertTriangle,
  Lock
} from 'lucide-react';
import { OrderRecord, OrderStatus, OrderDeliveryMethod, OrderModel, AppUser } from '../types';
import { 
  fetchOrdersApi, 
  createOrderApi, 
  updateOrderStatusApi, 
  deleteOrderApi, 
  playNewOrderSound,
  getCachedOrders 
} from '../ordersService';
import { requestPushPermission, setupAutoPermissionPrompt } from '../notifications';
import { formatEkleyen } from '../storage';
import { NewOrderModal } from './NewOrderModal';

interface SiparislerProps {
  currentUser: AppUser;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOrderCountChange?: (count: number) => void;
}

function formatRelativeTime(dateString: string): string {
  try {
    const now = Date.now();
    const past = new Date(dateString).getTime();
    const diffSec = Math.floor((now - past) / 1000);

    if (diffSec < 60) return 'az önce gönderildi';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} dakika önce gönderildi`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} saat önce gönderdi`;
    const diffDay = Math.floor(diffHour / 24);
    return `${diffDay} gün önce gönderdi`;
  } catch {
    return 'kısa süre önce gönderildi';
  }
}

export const Siparisler: React.FC<SiparislerProps> = ({ 
  currentUser,
  onShowToast,
  onOrderCountChange 
}) => {
  const [orders, setOrders] = useState<OrderRecord[]>(() => getCachedOrders());
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<Date>(new Date());
  
  // SAHİPLİK KURALI (veritabanı RLS politikasıyla birebir aynı):
  // İptal Et / Sil / durum değiştirme butonları sadece siparişi EKLEYEN kişiye açıktır.
  // Yöneticiler dahi başkasının siparişini düzenleyemez / silemez.
  const isOrderOwner = (order: OrderRecord): boolean =>
    !!order.createdBy && order.createdBy === currentUser.id;

  const prevNewCountRef = useRef<number>(0);
  const isFirstLoadRef = useRef(true);

  // Açılışta OneSignal iznini otomatik iste (uygulama açılınca).
  useEffect(() => {
    setupAutoPermissionPrompt();
  }, []);

  // Load orders from Supabase jobs table
  const loadOrders = async (silent = false) => {
    if (!silent) setIsLoading(true);
    setIsSyncing(true);
    setError(null);
    try {
      const data = await fetchOrdersApi();
      setOrders(data);
      setLastSyncTime(new Date());

      const newOrdersCount = data.filter((o) => o.status === 'Yeni Sipariş Geldi').length;
      if (onOrderCountChange) {
        onOrderCountChange(newOrdersCount);
      }

      // If new orders arrived while on page, play chime and notify
      if (!isFirstLoadRef.current && newOrdersCount > prevNewCountRef.current) {
        playNewOrderSound();
        onShowToast('🔔 Supabase: Yeni iş / sipariş geldi!', 'info');
      }
      prevNewCountRef.current = newOrdersCount;
      isFirstLoadRef.current = false;
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Supabase `jobs` tablosundan veriler alınamadı.');
    } finally {
      if (!silent) setIsLoading(false);
      setIsSyncing(false);
    }
  };

  // Real-time polling every 3 seconds for instant reflection across all phones/PCs
  useEffect(() => {
    loadOrders(false);
    const interval = setInterval(() => {
      loadOrders(true);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Submit new order to Supabase
  const handleCreateOrder = async (orderData: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    model: OrderModel;
    quantity: number;
    deliveryDate: string;
    deliveryMethod: OrderDeliveryMethod;
    notes?: string;
    email?: string;
  }) => {
    try {
      const created = await createOrderApi(orderData, currentUser);
      setOrders((prev) => [created, ...prev.filter((o) => o.id !== created.id)]);

      // Push sonucu GERÇEK: başarısızsa "Gönderildi" demiyoruz.
      if (created.pushResult && !created.pushResult.ok) {
        onShowToast(
          `Sipariş kaydedildi (#${created.orderNumber}) ama bildirim gönderilemedi: ${
            created.pushResult.error || 'bilinmeyen hata'
          }`,
          'error'
        );
      } else {
        const recipients = created.pushResult?.recipients;
        onShowToast(
          recipients && recipients > 0
            ? `İş kaydedildi ve ${recipients} cihaza bildirim gönderildi (#${created.orderNumber})`
            : `İş kaydedildi ve bildirim gönderildi (#${created.orderNumber})`,
          'success'
        );
      }
      loadOrders(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Sipariş kaydedilemedi.';
      onShowToast(message, 'error');
    }
  };

  // Change order status — sadece siparişi ekleyen kişi (RLS ile aynı kural)
  const handleStatusChange = async (order: OrderRecord, newStatus: OrderStatus) => {
    if (!isOrderOwner(order)) {
      onShowToast('Bu siparişi sadece ekleyen kişi düzenleyebilir veya silebilir.', 'error');
      return;
    }
    try {
      const updated = await updateOrderStatusApi(order.id, newStatus, currentUser);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
      // Üst menüdeki sipariş rozeti durum değişir değişmez güncellensin.
      loadOrders(true);
      onShowToast(`Durum "${newStatus}" olarak güncellendi`, 'success');
    } catch (err: any) {
      onShowToast(err?.message || 'Durum güncellenirken bir sorun oluştu.', 'error');
    }
  };

  // 5. İPTAL ET BUTONU: Durumu İptal Edildi olsun, liste silinmesin
  const handleCancelOrder = async (order: OrderRecord) => {
    if (!isOrderOwner(order)) {
      onShowToast('Bu siparişi sadece ekleyen kişi düzenleyebilir veya silebilir.', 'error');
      return;
    }
    if (order.status === 'İptal Edildi') {
      onShowToast('Bu sipariş zaten iptal edilmiş.', 'info');
      return;
    }
    if (window.confirm(`${order.orderNumber} numaralı siparişi iptal etmek istediğinize emin misiniz? (Kayıt silinmez, durumu İptal Edildi olur)`)) {
      await handleStatusChange(order, 'İptal Edildi');
      onShowToast(`${order.orderNumber} durumu İptal Edildi olarak işaretlendi.`, 'info');
    }
  };

  // 5. SİL BUTONU: "Emin misin? Bu işlem geri alınamaz" diye sorsun, evet dersem tamamen silsin
  const handleDeleteOrder = async (order: OrderRecord) => {
    if (!isOrderOwner(order)) {
      onShowToast('Bu siparişi sadece ekleyen kişi düzenleyebilir veya silebilir.', 'error');
      return;
    }
    if (window.confirm('Emin misin? Bu işlem geri alınamaz')) {
      try {
        await deleteOrderApi(order.id);
        setOrders((prev) => prev.filter((o) => o.id !== order.id));
        // Silinen sipariş sayacı da anında düşsün.
        loadOrders(true);
        onShowToast(`${order.orderNumber} siparişi veritabanından tamamen silindi.`, 'info');
      } catch (err: any) {
        onShowToast(err?.message || 'Sipariş silinirken bir sorun oluştu.', 'error');
      }
    }
  };

  // Filter orders
  const filteredOrders = orders.filter((o) => {
    if (statusFilter === 'all') return true;
    return o.status === statusFilter;
  });

  // Counts
  const newOrders = orders.filter((o) => o.status === 'Yeni Sipariş Geldi');
  const preparingOrders = orders.filter((o) => o.status === 'Hazırlanıyor');
  const readyOrders = orders.filter((o) => o.status === 'Hazır');
  const deliveredOrders = orders.filter((o) => o.status === 'Teslim Edildi / Kargoya Verildi');
  const cancelledOrders = orders.filter((o) => o.status === 'İptal Edildi');

  return (
    <div className="space-y-6 pb-12 text-slate-100">
      {/* Top Header Card (with Blue-Green breathing neon frame) */}
      <div className="neon-glow-card rounded-2xl p-4 sm:p-6 shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          {/* Görsel olarak gizli; senkronizasyon mantığı değişmedi. */}
          <div className="hidden items-center gap-2 mb-1">
            <span className="w-3 h-3 rounded-full bg-[#2ED9A0] animate-ping"></span>
            <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider">
              Supabase Canlı Veritabanı • Bilgisayar & Telefon Senkronize
            </span>
          </div>
          <h2 className="text-2xl font-black text-white flex items-center gap-2">
            <span>SİPARİŞLER VE MONTAJ İŞ TAKİBİ</span>
          </h2>
          <p className="hidden text-xs text-gray-400 mt-0.5 flex items-center gap-2">
            <span>Supabase `jobs` tablosu bağlı</span>
            <span className="text-gray-600">•</span>
            <span>Son kontrol: {lastSyncTime.toLocaleTimeString('tr-TR')}</span>
            {isSyncing && (
              <RefreshCw className="w-3.5 h-3.5 text-[#2D9CDB] animate-spin inline ml-1" />
            )}
          </p>
        </div>

        {/* User Identity & Notification Prompt */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={async () => {
              const granted = await requestPushPermission();
              onShowToast(
                granted === null
                  ? 'Bildirim sistemi yapılandırılmamış (OneSignal App ID eksik).'
                  : granted
                    ? 'Bildirimler açık! Yeni siparişlerde haber alacaksınız.'
                    : 'Bildirim izni verilmedi. Tarayıcı ayarlarından izin verebilirsiniz.',
                granted ? 'success' : 'error'
              );
            }}
            className="px-3 py-2 rounded-xl border border-[#2D9CDB]/40 bg-[#0e1b33] hover:bg-[#1a3158] text-xs font-bold text-[#2ED9A0] flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Bildirimleri Aktifleştir"
          >
            <Bell className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Bildirimleri Aç</span>
          </button>

          <button
            onClick={() => loadOrders(false)}
            title="Yenile"
            className="w-10 h-10 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 flex items-center justify-center text-[#2D9CDB] cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-[#2ED9A0]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Hata Mesajı Banner'ı */}
      {error && (
        <div
          style={{ display: /supabase/i.test(error || '') ? 'none' : undefined }}
          className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => loadOrders(false)}
            className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Action Banner to Add New Job (Glowing card) */}
      <div className="neon-glow-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 text-left w-full sm:w-auto">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-[#2D9CDB] to-[#2ED9A0] text-[#0B132B] flex items-center justify-center shadow-lg shrink-0">
            <Plus className="w-6 h-6 stroke-[3]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="hidden px-2 py-0.5 rounded text-[11px] font-black uppercase tracking-wide bg-[#2D9CDB] text-[#0B132B]">
                Supabase Portalı
              </span>
              <span className="text-xs text-gray-400 font-medium">Model kutulu & Anında Bildirimli</span>
            </div>
            <h3 className="text-base font-bold text-white mt-0.5">
              Yeni montaj / şarj cihazı siparişi veya işi ekleyin
            </h3>
          </div>
        </div>

        <button
          onClick={() => setIsModalOpen(true)}
          className="w-full sm:w-auto px-6 py-3.5 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 active:scale-[0.99] text-[#0B132B] font-black text-sm rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-5 h-5 stroke-[3]" />
          <span>+ Yeni Sipariş / İş Ekle</span>
        </button>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <button
          onClick={() => setStatusFilter(statusFilter === 'Yeni Sipariş Geldi' ? 'all' : 'Yeni Sipariş Geldi')}
          className={`p-4 rounded-2xl text-left transition-all cursor-pointer neon-glow-card shadow-lg ${
            statusFilter === 'Yeni Sipariş Geldi'
              ? 'ring-2 ring-red-400'
              : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-red-400 uppercase tracking-wider">YENİ İŞLER</span>
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping"></span>
          </div>
          <div className="text-3xl font-black text-red-400 mt-2">{newOrders.length}</div>
          <div className="text-[11px] text-gray-400 font-medium mt-0.5">Bekleyen yeni iş</div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'Hazırlanıyor' ? 'all' : 'Hazırlanıyor')}
          className={`p-4 rounded-2xl text-left transition-all cursor-pointer neon-glow-card shadow-lg ${
            statusFilter === 'Hazırlanıyor'
              ? 'ring-2 ring-[#2D9CDB]'
              : ''
          }`}
        >
          <span className="text-xs font-bold text-[#2D9CDB] uppercase tracking-wider">HAZIRLANIYOR</span>
          <div className="text-3xl font-black text-white mt-2">{preparingOrders.length}</div>
          <div className="text-[11px] text-gray-400 font-medium mt-0.5">İşlemde olan</div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'Hazır' ? 'all' : 'Hazır')}
          className={`p-4 rounded-2xl text-left transition-all cursor-pointer neon-glow-card shadow-lg ${
            statusFilter === 'Hazır'
              ? 'ring-2 ring-[#2ED9A0]'
              : ''
          }`}
        >
          <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider">HAZIR</span>
          <div className="text-3xl font-black text-white mt-2">{readyOrders.length}</div>
          <div className="text-[11px] text-gray-400 font-medium mt-0.5">Teslime hazır</div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'Teslim Edildi / Kargoya Verildi' ? 'all' : 'Teslim Edildi / Kargoya Verildi')}
          className={`p-4 rounded-2xl text-left transition-all cursor-pointer neon-glow-card shadow-lg ${
            statusFilter === 'Teslim Edildi / Kargoya Verildi'
              ? 'ring-2 ring-gray-400'
              : ''
          }`}
        >
          <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">TESLİM EDİLDİ</span>
          <div className="text-3xl font-black text-white mt-2">{deliveredOrders.length}</div>
          <div className="text-[11px] text-gray-400 font-medium mt-0.5">Tamamlanan</div>
        </button>

        <button
          onClick={() => setStatusFilter(statusFilter === 'İptal Edildi' ? 'all' : 'İptal Edildi')}
          className={`p-4 rounded-2xl text-left transition-all cursor-pointer neon-glow-card shadow-lg ${
            statusFilter === 'İptal Edildi'
              ? 'ring-2 ring-amber-400'
              : ''
          }`}
        >
          <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">İPTAL EDİLEN</span>
          <div className="text-3xl font-black text-amber-300 mt-2">{cancelledOrders.length}</div>
          <div className="text-[11px] text-gray-400 font-medium mt-0.5">İptal kayıtları</div>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="neon-glow-card rounded-2xl p-3 flex flex-wrap items-center gap-2 shadow-lg">
        <span className="text-xs font-bold text-gray-400 mr-2">FİLTRE:</span>
        {[
          { key: 'all', label: `Tümü (${orders.length})` },
          { key: 'Yeni Sipariş Geldi', label: `🚨 Yeni (${newOrders.length})` },
          { key: 'Hazırlanıyor', label: `⚡ Hazırlanıyor (${preparingOrders.length})` },
          { key: 'Hazır', label: `✅ Hazır (${readyOrders.length})` },
          { key: 'Teslim Edildi / Kargoya Verildi', label: `📦 Teslim Edildi (${deliveredOrders.length})` },
          { key: 'İptal Edildi', label: `⛔ İptal (${cancelledOrders.length})` },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              statusFilter === tab.key
                ? 'bg-[#2D9CDB] text-[#0B132B]'
                : 'bg-[#13233F] text-gray-300 hover:bg-[#1a3158]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Empty State */}
      {filteredOrders.length === 0 && !isLoading && (
        <div className="neon-glow-card rounded-2xl p-12 text-center border border-[#2D9CDB]/30">
          <div className="w-16 h-16 rounded-2xl bg-[#0e1b33] flex items-center justify-center text-[#2D9CDB] mx-auto mb-3 border border-[#2D9CDB]/30">
            <Box className="w-8 h-8" />
          </div>
          <h4 className="hidden text-lg font-bold text-white">Henüz Supabase kaydı bulunmuyor</h4>
          <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
            Üstteki "+ Yeni Sipariş / İş Ekle" butonuna basarak ilk gerçek işinizi ekleyebilirsiniz.
          </p>
        </div>
      )}

      {/* ================= ORDER CARDS LIST (WITH NEON GLOW FRAME & MODEL & CANCEL/DELETE BUTTONS) ================= */}
      <div className="space-y-5">
        {filteredOrders.map((order) => {
          const isNew = order.status === 'Yeni Sipariş Geldi';
          const isPreparing = order.status === 'Hazırlanıyor';
          const isReady = order.status === 'Hazır';
          const isDone = order.status === 'Teslim Edildi / Kargoya Verildi';
          const isCancelled = order.status === 'İptal Edildi';
          // Bu kartın İptal / Sil / durum butonlarını görüp göremeyeceği (sahiplik)
          const canManage = isOrderOwner(order);

          const cleanPhone = order.customerPhone.replace(/[^0-9+]/g, '');
          const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            order.customerAddress || order.customerName
          )}`;

          return (
            <div
              key={order.id}
              className={`rounded-2xl transition-all overflow-hidden neon-glow-card relative shadow-xl ${
                isCancelled ? 'opacity-90' : ''
              }`}
            >
              {/* Header Bar */}
              <div className={`p-3.5 sm:p-5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 border-b ${
                isNew 
                  ? 'bg-red-950/40 border-red-500/40' 
                  : isCancelled
                  ? 'bg-amber-950/30 border-amber-600/30'
                  : 'bg-[#0e1b33] border-gray-800'
              }`}>
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#13233F] border border-[#2ED9A0]/40 flex items-center justify-center text-[#2ED9A0] font-black shrink-0">
                    <Box className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="font-mono font-black text-xs sm:text-sm text-[#2ED9A0]">
                        {order.orderNumber}
                      </span>
                      {isNew && (
                        <span className="px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-black bg-red-600 text-white animate-pulse">
                          YENİ İŞ
                        </span>
                      )}
                      {/* Model Tag */}
                      <span className="px-2 py-0.5 rounded text-[11px] sm:text-xs font-black bg-[#2D9CDB]/20 text-[#2D9CDB] border border-[#2D9CDB]/50 truncate max-w-[160px]">
                        Model: {order.model || 'Belirtilmedi'}
                      </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-gray-400 flex items-center gap-1.5 mt-0.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatRelativeTime(order.createdAt)}</span>
                    </p>
                  </div>
                </div>

                {/* Status Pill */}
                <span
                  className={`text-[11px] sm:text-xs font-black px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl border shrink-0 ${
                    isNew
                      ? 'bg-red-500/20 text-red-400 border-red-500/40'
                      : isPreparing
                      ? 'bg-blue-500/20 text-[#2D9CDB] border-[#2D9CDB]/40'
                      : isReady
                      ? 'bg-emerald-500/20 text-[#2ED9A0] border-[#2ED9A0]/40'
                      : isCancelled
                      ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                      : 'bg-gray-700/30 text-gray-300 border-gray-600'
                  }`}
                >
                  {order.status}
                </span>
              </div>

              {/* Order Body Details */}
              <div className="p-5 sm:p-6 space-y-4 bg-[#13233F]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Customer Information */}
                  <div className="space-y-2.5">
                    <div>
                      <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block">
                        MÜŞTERİ BİLGİSİ
                      </span>
                      <h4 className="text-lg font-black text-white">
                        {order.customerName}
                      </h4>
                    </div>

                    {/* Phone with click-to-call */}
                    <div className="flex items-center gap-2">
                      <a
                        href={`tel:${cleanPhone}`}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-[#2D9CDB] font-bold text-sm border border-[#2D9CDB]/40 transition-colors group cursor-pointer"
                        title="Müşteriyi Ara"
                      >
                        <Phone className="w-4 h-4 text-[#2ED9A0] group-hover:scale-110 transition-transform" />
                        <span>{order.customerPhone}</span>
                        <span className="text-[10px] font-semibold bg-[#2D9CDB]/20 px-1.5 py-0.5 rounded text-[#2D9CDB] ml-1">
                          (tıkla ara)
                        </span>
                      </a>
                    </div>

                    {/* Address with click-to-maps */}
                    {order.customerAddress ? (
                      <div>
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-start gap-2 text-xs font-semibold text-gray-300 hover:text-[#2ED9A0] bg-[#0e1b33] hover:bg-[#1a3158] p-2.5 rounded-xl border border-gray-700 transition-colors w-full cursor-pointer group"
                          title="Google Haritalar'da Aç"
                        >
                          <MapPin className="w-4 h-4 text-[#2D9CDB] shrink-0 mt-0.5 group-hover:scale-110 transition-transform" />
                          <div className="flex-1">
                            <span className="font-bold text-white block">Adres:</span>
                            <span className="text-gray-300">{order.customerAddress}</span>
                            <span className="text-[10px] text-[#2ED9A0] font-bold flex items-center gap-1 mt-1">
                              (tıkla haritada aç) <ExternalLink className="w-3 h-3 inline" />
                            </span>
                          </div>
                        </a>
                      </div>
                    ) : (
                      <div className="text-xs text-gray-500 italic">Adres girilmedi</div>
                    )}
                  </div>

                  {/* Order Specifications & Model Box */}
                  <div className="bg-[#0e1b33] p-4 rounded-xl border border-gray-700/60 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        CİHAZ VE MODEL
                      </span>
                      {/* 1. MODEL GÖRÜNÜMÜ */}
                      <span className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] text-[#0B132B] text-xs font-black">
                        {order.model || 'Model Belirtilmedi'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-sm font-black text-white">
                      <Box className="w-4 h-4 text-[#2ED9A0]" />
                      <span>{order.quantity} Adet • {order.model}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-gray-800 text-xs">
                      <div>
                        <span className="text-gray-400 font-bold block text-[10px] uppercase">
                          Teslim Tarihi
                        </span>
                        <span className="font-bold text-white flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3.5 h-3.5 text-[#2ED9A0]" />
                          {order.deliveryDate || 'Belirtilmedi'}
                        </span>
                      </div>
                      <div>
                        <span className="text-gray-400 font-bold block text-[10px] uppercase">
                          Teslim Şekli
                        </span>
                        <span className="font-bold text-white flex items-center gap-1 mt-0.5">
                          <Truck className="w-3.5 h-3.5 text-[#2D9CDB]" />
                          {order.deliveryMethod}
                        </span>
                      </div>
                    </div>

                    {order.notes && (
                      <div className="pt-2 border-t border-gray-800 text-xs">
                        <span className="text-gray-400 font-bold block text-[10px] uppercase flex items-center gap-1">
                          <FileText className="w-3 h-3 text-[#2ED9A0]" />
                          Not / E-posta
                        </span>
                        <p className="text-gray-300 font-medium mt-0.5 bg-[#13233F] p-2 rounded-lg border border-gray-700">
                          {order.notes}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Status Progression Bar */}
                <div className="pt-2 border-t border-gray-800">
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { s: 'Yeni Sipariş Geldi', label: '1. Yeni' },
                      { s: 'Hazırlanıyor', label: '2. Hazırlanıyor' },
                      { s: 'Hazır', label: '3. Hazır' },
                      { s: 'Teslim Edildi / Kargoya Verildi', label: '4. Teslim Edildi' },
                    ].map((step, idx) => {
                      const stepOrder = [
                        'Yeni Sipariş Geldi',
                        'Hazırlanıyor',
                        'Hazır',
                        'Teslim Edildi / Kargoya Verildi',
                      ];
                      const currentIdx = stepOrder.indexOf(order.status);
                      const isCompleted = currentIdx >= idx;
                      const isCurrent = currentIdx === idx;

                      return (
                        <div
                          key={step.s}
                          className={`py-1.5 px-2 rounded-lg text-center text-[10px] font-bold transition-all ${
                            isCurrent
                              ? 'bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] text-[#0B132B] shadow-md'
                              : isCompleted
                              ? 'bg-[#1a3158] text-[#2ED9A0]'
                              : 'bg-[#0e1b33] text-gray-500'
                          }`}
                        >
                          {step.label}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* ================= 5. SİPARİŞTE İPTAL / SİL BUTONU & DURUM BUTONLARI ================= */}
                <div className="pt-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 border-t border-gray-800">
                  {/* Left: İptal Et ve Sil Butonları — SADECE SIPARIŞİ EKLEYEN KİŞİ GÖRÜR */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {canManage ? (
                      <>
                        {/* İPTAL BUTONU */}
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(order)}
                          className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-amber-600/40 bg-amber-950/20 hover:bg-amber-900/40 text-amber-300 font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          title="Siparişi İptal Et (Liste silinmez)"
                        >
                          <XCircle className="w-3.5 h-3.5 text-amber-400" />
                          <span>İptal Et</span>
                        </button>

                        {/* SİL BUTONU */}
                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(order)}
                          className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-red-600/40 bg-red-950/20 hover:bg-red-900/40 text-red-300 font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          title="Siparişi Tamamen Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-400" />
                          <span>Sil</span>
                        </button>
                      </>
                    ) : (
                      /* Ekleyen kişi olmayan: kilit bilgilendirmesi */
                      <div
                        className="px-3 py-1.5 sm:py-2 rounded-xl border border-gray-700 bg-[#0e1b33] text-gray-400 font-bold text-[11px] flex items-center gap-1.5"
                        title="Yetki kısıtlı: sadece siparişi ekleyen kişi"
                      >
                        <Lock className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                        <span>Bu siparişi sadece ekleyen kişi düzenleyebilir veya silebilir.</span>
                      </div>
                    )}
                  </div>

                  {/* Right: Status Flow Action Buttons — SADECE SIPARIŞİ EKLEYEN KİŞİ GÖRÜR */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {canManage && isNew && (
                      <button
                        onClick={() => handleStatusChange(order, 'Hazırlanıyor')}
                        className="px-3.5 sm:px-5 py-2 sm:py-2.5 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 text-[#0B132B] font-black text-xs sm:text-sm rounded-xl transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <PlayCircle className="w-4 h-4 stroke-[2.5]" />
                        <span>HAZIRLAMAYA BAŞLA</span>
                      </button>
                    )}

                    {canManage && isPreparing && (
                      <button
                        onClick={() => handleStatusChange(order, 'Hazır')}
                        className="px-3.5 sm:px-5 py-2 sm:py-2.5 bg-[#2D9CDB] hover:bg-[#2582b8] text-white font-black text-xs sm:text-sm rounded-xl transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                        <span>HAZIRLANDI (BİTTİ)</span>
                      </button>
                    )}

                    {canManage && isReady && (
                      <button
                        onClick={() => handleStatusChange(order, 'Teslim Edildi / Kargoya Verildi')}
                        className="px-3.5 sm:px-5 py-2 sm:py-2.5 bg-[#2ED9A0] hover:bg-[#25b585] text-[#0B132B] font-black text-xs sm:text-sm rounded-xl transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <PackageCheck className="w-4 h-4 stroke-[2.5]" />
                        <span>TESLİM EDİLDİ</span>
                      </button>
                    )}

                    {isDone && (
                      <div className="px-3 py-1.5 sm:py-2 bg-emerald-950/40 border border-[#2ED9A0]/40 text-[#2ED9A0] rounded-xl font-bold text-xs flex items-center gap-1.5 whitespace-nowrap">
                        <Check className="w-4 h-4" />
                        <span>Tamamlandı</span>
                      </div>
                    )}

                    {isCancelled && (
                      <div className="px-3 py-1.5 sm:py-2 bg-amber-950/40 border border-amber-600/40 text-amber-300 rounded-xl font-bold text-xs flex items-center gap-1.5 whitespace-nowrap">
                        <XCircle className="w-4 h-4" />
                        <span>İptal Edildi</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Ekleyen Bilgisi - Her kartın en altına, küçük yazıyla: "Ekleyen: Yasin - 10.11.2026 21:45" */}
                <div className="pt-2.5 mt-1 border-t border-gray-800/80 flex items-center justify-between text-[11px] text-gray-400">
                  <span className="font-medium text-gray-400">
                    {formatEkleyen(order.createdByName || order.createdBy || order.senderName, order.createdAt)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* New Order Modal */}
      <NewOrderModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateOrder}
      />
    </div>
  );
};
