import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, updateDeviceStatusSupabase } from '../supabaseClient';
import { getTodayDateString } from '../storage';
import { notifyApp } from '../lib/appNotifications';
import { DeviceStatus } from '../types';
import { formatDateTR, formatTimeTR } from '../utils/dateFormat';
import { normalizeSerialSearch } from '../utils/serialNormalize';
import { ShippingModal } from './ShippingModal';
import {
  Inbox,
  Search,
  Activity,
  CheckCircle,
  Wrench,
  RefreshCw,
  AlertCircle,
  Calendar,
  Phone,
  Loader2,
  ShieldCheck,
  Package,
  Truck,
  X,
} from 'lucide-react';

/**
 * TEKNİK SERVİS sekmesi
 * ------------------------------------------------------------------
 * Bu ekran diğer sekmelerden TAMAMEN BAĞIMSIZDIR:
 *  - `devices` prop'u almaz, App'in state'ini okumaz.
 *  - Kendi Supabase sorgusunu yapar; servis durumları ve teslim edilenler çekilir.
 *  - `durum` filtresi `.neq(...)` ile DEĞİL, `.in(...)` ile kurulur.
 *  - Hızlı durum filtresi (Tümü / Serviste / Teslim Edildi) istemci tarafında uygulanır.
 */

/** Serviste kabul edilen 5 durum (ekran sırası) */
const SERVICE_STATUSES: DeviceStatus[] = [
  'Teslim Alındı',
  'Bakılıyor',
  'Test Ediliyor',
  'Teslime Hazır',
  'Kargoda',
];

/**
 * Kart içindeki durum seçici: 5 seçenek.
 * "Kargoda" burada YOKTUR; yalnızca "Kargoya Ver" modalı ile seçilebilir.
 * DB karşılıkları: Teslim Alındı=received, Bakılıyor=in_repair,
 * Test Ediliyor=testing, Teslime Hazır=ready, Teslim Edildi=delivered.
 */
const STATUS_CHANGE_OPTIONS: DeviceStatus[] = [
  'Teslim Alındı',
  'Bakılıyor',
  'Test Ediliyor',
  'Teslime Hazır',
  'Teslim Edildi',
];

/**
 * Veritabanında `durum` alanı İngilizce anahtar tutuyor (received, in_repair, ...).
 * Eski kayıtlarda Türkçe değer olma ihtimaline karşı iki biçim de filtrelenir.
 */
const SERVICE_STATUS_KEYS = [
  'received',
  'in_repair',
  'testing',
  'ready',
  'kargoda',
  'Teslim Alındı',
  'Bakılıyor',
  'Test Ediliyor',
  'Teslime Hazır',
  'Kargoda',
];

const DB_TO_STATUS: Record<string, DeviceStatus> = {
  received: 'Teslim Alındı',
  in_repair: 'Bakılıyor',
  testing: 'Test Ediliyor',
  ready: 'Teslime Hazır',
  kargoda: 'Kargoda',
  delivered: 'Teslim Edildi',
  'Teslim Alındı': 'Teslim Alındı',
  'Bakılıyor': 'Bakılıyor',
  'Test Ediliyor': 'Test Ediliyor',
  'Teslime Hazır': 'Teslime Hazır',
  'Kargoda': 'Kargoda',
  'Teslim Edildi': 'Teslim Edildi',
};

/** Hızlı durum filtresinin "Teslim Edildi" seçeneği için ek anahtarlar. */
const DELIVERED_STATUS_KEYS = ['delivered', 'Teslim Edildi'];
const TUM_DURUM_ANAHTARLARI = [...SERVICE_STATUS_KEYS, ...DELIVERED_STATUS_KEYS];

const STATUS_CARDS: { status: DeviceStatus; icon: React.ReactNode; accent: string; ring: string }[] = [
  {
    status: 'Teslim Alındı',
    icon: <Inbox className="w-5 h-5 text-[#0090D9]" />,
    accent: 'text-[#0090D9]',
    ring: 'border-[#0090D9]/40',
  },
  {
    status: 'Bakılıyor',
    icon: <Search className="w-5 h-5 text-[#5EBE2F]" />,
    accent: 'text-[#5EBE2F]',
    ring: 'border-[#5EBE2F]/40',
  },
  {
    status: 'Test Ediliyor',
    icon: <Activity className="w-5 h-5 text-[#0090D9]" />,
    accent: 'text-[#0090D9]',
    ring: 'border-[#0090D9]/40',
  },
  {
    status: 'Teslime Hazır',
    icon: <CheckCircle className="w-5 h-5 text-[#5EBE2F]" />,
    accent: 'text-[#5EBE2F]',
    ring: 'border-[#5EBE2F]/40',
  },
  {
    status: 'Kargoda',
    icon: <Truck className="w-5 h-5 text-[#2D9CDB]" />,
    accent: 'text-[#2D9CDB]',
    ring: 'border-[#2D9CDB]/40',
  },
];

interface ServiceDevice {
  id: string;
  trackingCode: string;
  seriNo: string;
  fullName: string;
  phone: string;
  device: string;
  brandModel: string;
  complaint: string;
  replacedParts: string;
  technician: string;
  warrantyStatus: string;
  status: DeviceStatus;
  cargoCompany: string;
  cargoTrackingNo: string;
  createdAt: string;
  createdByName: string;
}

function mapRow(row: any): ServiceDevice {
  const customer = Array.isArray(row?.customers) ? row.customers[0] : row?.customers;
  const rawStatus = String(row?.durum ?? 'received').trim();
  const status = DB_TO_STATUS[rawStatus] || 'Teslim Alındı';

  return {
    id: String(row?.id ?? ''),
    trackingCode: row?.takip_no || '—',
    seriNo: row?.seri_no || row?.serial_no || row?.device_serial || row?.seriNo || '',
    fullName: customer?.ad_soyad || 'İsimsiz Müşteri',
    phone: customer?.telefon || '',
    device: row?.cihaz_adi || 'EWatt Şarj Cihazı',
    brandModel: row?.marka_model || '',
    complaint: row?.ariza || '',
    replacedParts: row?.yapilan_islem || row?.replaced_parts || '',
    technician: row?.teknisyen || row?.technician || '',
    warrantyStatus: row?.garanti_durumu || 'Garanti Kapsamında',
    status,
    cargoCompany: row?.shipping_carrier || row?.kargo_firmasi || '',
    cargoTrackingNo: row?.tracking_number || row?.kargo_takip_no || '',
    createdAt: row?.created_at || new Date().toISOString(),
    createdByName: row?.created_by_name || row?.created_by || '',
  };
}

/** İki tarih arasındaki takvim günü farkı (negatifse 0). */
function daysSince(dateIso: string): number {
  const created = new Date(dateIso);
  if (Number.isNaN(created.getTime())) return 0;

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = startOfDay(new Date()) - startOfDay(created);
  return Math.max(0, Math.round(diff / 86_400_000));
}

function daysLabel(dateIso: string): string {
  const days = daysSince(dateIso);
  if (days <= 0) return 'Bugün geldi';
  return `${days} gündür serviste`;
}

function formatDate(dateIso: string): string {
  return formatDateTR(dateIso, '—');
}

type HizliDurum = 'serviste' | 'teslim' | 'all';

const HIZLI_DURUM_SECENEKLERI: { value: HizliDurum; label: string }[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'serviste', label: 'Serviste' },
  { value: 'teslim', label: 'Teslim Edildi' },
];

/** Arama: büyük/küçük harf duyarsız, baş/son boşluklar temizlenmiş. */
function aramaMetni(deger: string | null | undefined): string {
  return String(deger ?? '').toLocaleLowerCase('tr-TR').trim();
}

/**
 * Alan eşleşmesi. Barkod okuyucu / telefon biçimleri için nokta, tire, boşluk
 * gibi ayırıcılar yok sayılır; böylece "EWT-6598", "ewt6598" ve "6598"
 * aynı kaydı bulur.
 */
function alanEslesir(alan: string | null | undefined, arama: string): boolean {
  if (!arama) return true;
  const norm = aramaMetni(alan);
  if (norm.includes(arama)) return true;

  // Türkçe karakterleri sadeleştir: "Kontaktör" ↔ "kontaktor", "AYŞE" ↔ "ayse".
  const sadeleştir = (deger: string) =>
    aramaMetni(deger)
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]/g, '');

  const sadeArama = sadeleştir(arama);
  if (!sadeArama) return false;
  return sadeleştir(String(alan ?? '')).includes(sadeArama);
}

export const TeknikServis: React.FC = () => {
  const [devices, setDevices] = useState<ServiceDevice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  // Hızlı arama ve durum filtresi (kartların hemen üstünde)
  const [searchQuery, setSearchQuery] = useState('');
  const [hizliDurum, setHizliDurum] = useState<HizliDurum>('serviste');
  // "Kargoya Ver" / sevkiyat modalı için seçilen cihaz
  const [shippingDevice, setShippingDevice] = useState<ServiceDevice | null>(null);

  const loadServiceDevices = useCallback(async (silent = false) => {
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const { data, error: queryError } = await supabase
        .from('devices')
        .select('*, customers(*)')
        .in('durum', TUM_DURUM_ANAHTARLARI)
        .order('created_at', { ascending: false });

      if (queryError) throw queryError;

      setDevices((data || []).map(mapRow));
      setLastChecked(formatTimeTR());
    } catch (err: any) {
      console.error('TeknikServis fetch error:', err);
      setError(
        err?.message
          ? `Servisteki cihazlar okunamadı: ${err.message}`
          : 'Servisteki cihazlar okunamadı. Bağlantınızı kontrol edin.'
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadServiceDevices(false);

    // Sekme açıkken 30 saniyede bir sessizce yenile (diğer sekmeleri etkilemez).
    const interval = setInterval(() => {
      loadServiceDevices(true);
    }, 30_000);

    return () => clearInterval(interval);
  }, [loadServiceDevices]);

  // Durum değişiminde App.tsx'teki handleUpdateStatus KULLANILMAZ;
  // supabaseClient'taki updateDeviceStatusSupabase doğrudan çağrılır.
  const handleStatusChange = async (device: ServiceDevice, newStatus: DeviceStatus) => {
    // "Kargoda" durumuna yalnızca "Kargoya Ver" modalı ile geçilebilir.
    if (newStatus === 'Kargoda') {
      setError(
        `${device.fullName} için "Kargoda" durumuna yalnızca "Kargoya Ver" butonu ile geçilebilir.`
      );
      return;
    }

    if (updatingId === device.id) return;

    // "Teslime Hazır": kargo modalı her seçimde anında açılır.
    // Durum zaten "Teslime Hazır" ise Supabase'e tekrar yazılmaz, sadece modal açılır.
    if (newStatus === 'Teslime Hazır') {
      setShippingDevice({ ...device, status: 'Teslime Hazır' });
      if (device.status === newStatus) return;
    } else if (device.status === newStatus) {
      return;
    }

    setUpdatingId(device.id);
    setError(null);

    try {
      const deliveredDate = newStatus === 'Teslim Edildi' ? getTodayDateString() : undefined;
      await updateDeviceStatusSupabase(device.id, newStatus, deliveredDate);
      notifyApp({
        type: 'status',
        title: 'Cihaz durumu',
        body: `${device.fullName} • ${newStatus}`,
      });
      // Kendi listesini yeniden yükle: varsayılan "Serviste" filtresinde
      // Teslim Edildi kaydı gizlenir, "Tümü"/"Teslim Edildi" seçiliyse görünür.
      await loadServiceDevices(true);
    } catch (err: any) {
      console.error('TeknikServis status update error:', err);
      setError(
        err?.message ? `Durum güncellenemedi: ${err.message}` : 'Durum güncellenemedi.'
      );
    } finally {
      setUpdatingId(null);
    }
  };

  // Sevkiyat modalı sunucuda başarıyla kaydedildiğinde listeyi tazele.
  const handleShippingSaved = async () => {
    await loadServiceDevices(true);
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const status of SERVICE_STATUSES) map[status] = 0;
    for (const device of devices) {
      if (map[device.status] !== undefined) map[device.status] += 1;
    }
    return map;
  }, [devices]);

  const arama = aramaMetni(searchQuery);

  /** Anlık arama + hızlı durum filtresi. */
  const filteredDevices = useMemo(() => {
    return devices.filter((device) => {
      if (hizliDurum === 'serviste' && !SERVICE_STATUSES.includes(device.status)) return false;
      if (hizliDurum === 'teslim' && device.status !== 'Teslim Edildi') return false;
      if (!arama) return true;

      return [
        device.trackingCode, // Servis takip kodu (EWT-6598 / 6598)
        device.seriNo, // Cihaz seri no (USB barkod okuyucu)
        device.fullName, // Müşteri ad soyad
        device.phone, // Telefon
        device.device, // Cihaz
        device.brandModel, // Marka / model
        device.complaint, // Arıza
        device.replacedParts, // Değişen parça
      ].some((alan) => alanEslesir(alan, arama));
    });
  }, [devices, arama, hizliDurum]);

  return (
    <div className="space-y-6 pb-12">
      {/* 5 DURUM KARTI */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {STATUS_CARDS.map((card) => (
          <div
            key={card.status}
            className="neon-glow-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-2 gap-2">
              <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                {card.status}
              </span>
              <div
                className={`w-8 h-8 rounded-lg bg-[#0e1b33] flex items-center justify-center border ${card.ring} shrink-0`}
              >
                {card.icon}
              </div>
            </div>
            <div className={`text-3xl font-black tabular-nums ${card.accent}`}>
              {counts[card.status] ?? 0}
            </div>
          </div>
        ))}
      </div>

      {/* HATA */}
      {error && (
        <div
          style={{ display: /supabase/i.test(error || '') ? 'none' : undefined }}
          className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <span className="break-words">{error}</span>
          </div>
          <button
            onClick={() => loadServiceDevices(false)}
            className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* SERVİSTEKİ CİHAZLAR */}
      <div className="neon-glow-card rounded-2xl p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-[#2D9CDB]/20">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <Wrench className="w-6 h-6 text-[#2ED9A0]" />
              <span>Servisteki Cihazlar</span>
            </h2>
            <p className="text-sm text-gray-300 mt-0.5">
              {hizliDurum === 'serviste' && !arama ? (
                <>
                  Toplam <span className="font-bold text-[#2ED9A0]">{filteredDevices.length}</span> cihaz serviste
                </>
              ) : (
                <>
                  <span className="font-bold text-[#2ED9A0]">{filteredDevices.length}</span> kayıt listeleniyor
                </>
              )}
              <span className="hidden">{lastChecked ? ` · Son kontrol: ${lastChecked}` : ''}</span>
            </p>
          </div>

          <button
            onClick={() => loadServiceDevices(true)}
            disabled={isLoading || isRefreshing}
            title="Yenile"
            className="self-start sm:self-auto flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 text-[#2D9CDB] font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#2ED9A0]' : ''}`} />
            <span>Yenile</span>
          </button>
        </div>

        {/* HIZLI ARAMA + DURUM FİLTRESİ — kartların hemen üstünde, tam genişlik */}
        <div className="mt-4 pt-4 border-t border-[#2D9CDB]/15 flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#2D9CDB] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(normalizeSerialSearch(e.target.value))}
              placeholder="Servis takip kodu (EWT-...), seri no (EWA-...), müşteri adı, telefon veya cihaz ara..."
              aria-label="Servis kayıtlarında ara"
              autoComplete="off"
              spellCheck={false}
              className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/40 text-gray-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#2D9CDB]/50 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="Aramayı temizle"
                aria-label="Aramayı temizle"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#1a3158] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 shrink-0"
            role="group"
            aria-label="Durum filtresi"
          >
            {HIZLI_DURUM_SECENEKLERI.map((secenek) => (
              <button
                key={secenek.value}
                type="button"
                onClick={() => setHizliDurum(secenek.value)}
                aria-pressed={hizliDurum === secenek.value}
                className={`px-3 py-1.5 rounded-lg text-xs font-black whitespace-nowrap transition-colors cursor-pointer ${
                  hizliDurum === secenek.value
                    ? 'bg-[#2D9CDB] border border-transparent text-white shadow-md shadow-[#2D9CDB]/20'
                    : 'appearance-none bg-transparent border border-slate-700/50 text-gray-300 hover:text-white hover:bg-[#1a3158]'
                }`}
              >
                {secenek.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-gray-400">
            <Loader2 className="w-7 h-7 animate-spin text-[#2ED9A0]" />
            <span className="text-sm font-bold">Servisteki cihazlar yükleniyor…</span>
          </div>
        ) : devices.length === 0 ? (
          <div className="py-12 text-center">
            <Wrench className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white">Serviste Cihaz Yok</h3>
            <p className="text-sm text-gray-400 max-w-sm mx-auto mt-1">
              Şu anda teslim alınmış, bakımda, testte, teslime hazır veya kargoda cihaz bulunmuyor.
            </p>
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="py-12 text-center">
            <Search className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white">Kayıt Bulunamadı</h3>
            <p className="text-sm text-gray-400 max-w-sm mx-auto mt-1">
              Arama veya durum filtresine uyan cihaz bulunamadı.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setHizliDurum('all');
              }}
              className="mt-4 px-4 py-2 rounded-xl bg-[#2D9CDB] text-white text-xs font-black transition-colors cursor-pointer"
            >
              Filtreleri Temizle
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#2D9CDB]/15 mt-3">
            {filteredDevices.map((device) => {
              const isReady = device.status === 'Teslime Hazır';
              // Süre, cihazın servise giriş tarihi olan devices.created_at alanından hesaplanır.
              const waitingDays = daysSince(device.createdAt);

              return (
                <div
                  key={device.id}
                  className="py-4 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#0e1b33]/60 -mx-3 px-3 rounded-xl transition-colors"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-black text-white break-words">
                        {device.fullName}
                      </span>
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-[#0e1b33] text-gray-200 border border-[#2D9CDB]/40">
                        {device.trackingCode}
                      </span>
                      <span
                        className={`text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${
                          isReady
                            ? 'bg-[#2ED9A0]/15 text-[#2ED9A0] border-[#2ED9A0]/40'
                            : 'bg-[#2D9CDB]/15 text-[#2D9CDB] border-[#2D9CDB]/40'
                        }`}
                      >
                        {device.status}
                      </span>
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
                        <span>{device.warrantyStatus}</span>
                      </span>
                      {device.cargoCompany && device.cargoTrackingNo && (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full border border-[#2D9CDB]/40 bg-[#2D9CDB]/15 text-[#2D9CDB] flex items-center gap-1">
                          <Truck className="w-3 h-3" />
                          <span>{device.cargoCompany} · {device.cargoTrackingNo}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-base font-bold text-gray-200 flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-[#2D9CDB] shrink-0" />
                      <span>{device.device}</span>
                      {device.brandModel && (
                        <span className="text-sm font-medium text-gray-400">· {device.brandModel}</span>
                      )}
                    </p>

                    {device.seriNo && (
                      <p className="text-xs text-gray-400">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-[#0e1b33] text-gray-200 border border-[#2D9CDB]/40">
                          Seri No: {device.seriNo}
                        </span>
                      </p>
                    )}

                    {device.complaint && (
                      <p className="text-xs text-gray-300 flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-[#2D9CDB] shrink-0 mt-0.5" />
                        <span>
                          Arıza: <strong className="text-white">{device.complaint}</strong>
                        </span>
                      </p>
                    )}

                    {device.replacedParts && (
                      <p className="text-xs text-gray-300 flex items-start gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0 mt-0.5" />
                        <span>
                          Değişen Parça: <strong className="text-white">{device.replacedParts}</strong>
                        </span>
                      </p>
                    )}

                    <p className="text-xs text-gray-300 flex items-start gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0 mt-0.5" />
                      <span>
                        Teknisyen: <strong className="text-white">{device.technician?.trim() || 'belirtilmemiş'}</strong>
                      </span>
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0" />
                        <span>Geliş: {formatDate(device.createdAt)}</span>
                      </span>
                      {device.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-[#2D9CDB] shrink-0" />
                          <span>{device.phone}</span>
                        </span>
                      )}
                      {device.createdByName && <span>· Ekleyen: {device.createdByName}</span>}
                    </div>
                  </div>

                  {/* Durum seçici + kaç gündür serviste.
                      Süre, cihazın servise giriş tarihi olan devices.created_at üzerinden hesaplanır. */}
                  <div className="shrink-0 self-start lg:self-center flex flex-col gap-2">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor={`status-${device.id}`}
                        className="text-[10px] font-bold uppercase tracking-wider text-gray-400"
                      >
                        {updatingId === device.id ? 'Kaydediliyor…' : 'Durum Değiştir'}
                      </label>
                      <select
                        id={`status-${device.id}`}
                        value={device.status}
                        onChange={(e) => handleStatusChange(device, e.target.value as DeviceStatus)}
                        disabled={updatingId === device.id}
                        className="px-3 py-2 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/40 text-gray-200 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                      >
                        {STATUS_CHANGE_OPTIONS.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                        {/* Mevcut durum Kargoda ise seçicide görünür kalsın. */}
                        {device.status === 'Kargoda' && (
                          <option value="Kargoda">Kargoda</option>
                        )}
                      </select>
                    </div>

                    {/* "Kargoya Ver" - yalnızca Teslime Hazır kayıtlarda */}
                    {isReady && (
                      <button
                        type="button"
                        onClick={() => setShippingDevice(device)}
                        className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#2D9CDB] hover:bg-[#2487c0] text-white text-xs font-black transition-colors cursor-pointer shadow-md shadow-[#2D9CDB]/20"
                      >
                        <Truck className="w-4 h-4" />
                        <span>Kargoya Ver</span>
                      </button>
                    )}

                    <div
                      className={`px-3.5 py-2 rounded-xl border text-center ${
                        waitingDays >= 7
                          ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                          : 'bg-[#0e1b33] border-[#2D9CDB]/30 text-gray-200'
                      }`}
                    >
                      <div className="text-sm font-black tabular-nums">{daysLabel(device.createdAt)}</div>
                      <div className="text-[10px] font-medium text-gray-400 mt-0.5">
                        {waitingDays} gündür serviste
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* "Kargoya Ver" / Sevkiyat Modalı - yalnızca Teslime Hazır kayıtlar için açılır */}
      <ShippingModal
        deviceId={shippingDevice ? shippingDevice.id : null}
        deviceLabel={shippingDevice?.fullName}
        deviceTrackingCode={shippingDevice?.trackingCode}
        initialCarrier={shippingDevice?.cargoCompany}
        initialTrackingNumber={shippingDevice?.cargoTrackingNo}
        onClose={() => setShippingDevice(null)}
        onSaved={handleShippingSaved}
      />
    </div>
  );
};
