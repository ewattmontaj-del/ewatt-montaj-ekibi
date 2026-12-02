import { DeviceRecord, DeviceStatus, WarrantyStatus } from './types';
import { formatDateTimeTR } from './utils/dateFormat';

const STORAGE_KEY = 'ewatt_devices_v6';

export const getTodayDateString = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

import { STATUS_MAP_FROM_DB, fetchDevicesSupabase } from './supabaseClient';

// Mock ve örnek veri tamamen kaldırıldı - Gerçek Supabase veritabanı kullanılır
const INITIAL_RECORDS: DeviceRecord[] = [];

export function mapSupabaseDeviceToRecord(dev: any): DeviceRecord {
  const cust = dev.customers || {};
  const statusKey = String(dev.durum ?? 'received').trim();
  const status = (STATUS_MAP_FROM_DB[statusKey] as DeviceStatus) || 'Teslim Alındı';
  // Yeni sevkiyat kolonları önceliklidir; eski kayıtlarda Türkçe kolonlara düşülür.
  const deliveredRaw = dev.received_at || dev.teslim_tarihi || '';

  return {
    id: String(dev.id),
    trackingCode: dev.takip_no || generateTrackingCode(),
    fullName: cust.ad_soyad || 'İsimsiz Müşteri',
    phone: cust.telefon || cust.phone || '',
    device: dev.cihaz_adi || 'EWatt Şarj Cihazı',
    brandModel: dev.marka_model || '',
    seriNo: dev.seri_no || dev.seriNo || dev.serial_no || dev.device_serial || '',
    complaint: dev.ariza || '',
    replacedParts: dev.yapilan_islem || '',
    technician: dev.teknisyen || dev.technician || '',
    warrantyStatus: (dev.garanti_durumu as WarrantyStatus) || 'Garanti Kapsamında',
    receivedDate: dev.created_at ? dev.created_at.split('T')[0] : getTodayDateString(),
    deliveredDate: deliveredRaw ? deliveredRaw.split('T')[0] : '',
    // Teslim zamanı tarih + saat olarak korunur (yeni kayıtlarda ISO, eskilerde tarih).
    deliveredAt: deliveredRaw,
    status,
    // Kargo alanları eski kayıtlarda yoktur; boş string olarak güvenle okunur.
    cargoCompany: dev.shipping_carrier || dev.kargo_firmasi || '',
    cargoTrackingNo: dev.tracking_number || dev.kargo_takip_no || '',
    email: cust.email || cust.eposta || cust.e_mail || cust.mail || '',
    shippedAt: dev.shipped_at || '',
    receivedAt: dev.received_at || '',
    createdBy: dev.created_by_id || dev.createdBy || dev.created_by || 'Bilinmiyor',
    createdByName: dev.created_by_name || dev.createdByName || dev.created_by || cust.ad_soyad || 'Bilinmiyor',
    created_by: dev.created_by || dev.createdBy || cust.created_by || 'Bilinmiyor',
    createdAt: dev.created_at || new Date().toISOString(),
    updatedAt: dev.created_at || new Date().toISOString(),
  };
}

export const loadDevicesFromSupabase = async (): Promise<DeviceRecord[]> => {
  try {
    const rawData = await fetchDevicesSupabase();
    if (rawData && rawData.length > 0) {
      const records = rawData.map(mapSupabaseDeviceToRecord);
      saveDevices(records);
      return records;
    }
    // Veritabanı boşsa boş liste döndür (asla sahte veri yok)
    saveDevices([]);
    return [];
  } catch (err) {
    console.error('loadDevicesFromSupabase error:', err);
    return loadDevices();
  }
};

export const loadDevices = (): DeviceRecord[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const normalizeWarranty = (warranty: any): WarrantyStatus => {
  const allowed: WarrantyStatus[] = ['Garanti Kapsamında', 'Garanti Dışı', 'Ücretli'];
  if (allowed.includes(warranty)) return warranty;
  return 'Garanti Kapsamında';
};

const normalizeStatus = (status: any): DeviceStatus => {
  const allowed: DeviceStatus[] = ['Teslim Alındı', 'Bakılıyor', 'Test Ediliyor', 'Teslime Hazır', 'Kargoda', 'Teslim Edildi'];
  if (allowed.includes(status)) return status;
  if (status === 'Ekip Yolda' || status === 'İşlemde') return 'Bakılıyor';
  if (status === 'Parça Bekliyor') return 'Test Ediliyor';
  if (status === 'Tamamlandı') return 'Teslime Hazır';
  return 'Teslim Alındı';
};

export const saveDevices = (devices: DeviceRecord[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(devices));
  } catch (err) {
    console.error('Save error:', err);
  }
};

export const generateTrackingCode = (): string => {
  const randomDigits = Math.floor(1000 + Math.random() * 9000);
  return `EWT-${randomDigits}`;
};

export const getCustomerTrackingUrl = (trackingCode: string): string => {
  const origin = window.location.origin;
  const pathname = window.location.pathname;
  return `${origin}${pathname}?track=${trackingCode}`;
};

export const formatPhoneForWhatsApp = (phone: string): string => {
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '9' + cleaned;
  } else if (!cleaned.startsWith('90') && cleaned.length === 10) {
    cleaned = '90' + cleaned;
  }
  return cleaned;
};

export const getDeviceDisplayName = (record: DeviceRecord): string => {
  const baseDevice = record.device?.trim() || record.customDevice?.trim() || 'EWatt Şarj Cihazı';
  if (record.brandModel && record.brandModel.trim()) {
    if (!baseDevice.toLowerCase().includes(record.brandModel.trim().toLowerCase())) {
      return `${baseDevice} (${record.brandModel.trim()})`;
    }
  }
  return baseDevice;
};

export const createWhatsAppUrl = (
  phone: string,
  trackingCode: string,
  fullName?: string,
  deviceName?: string,
  _cargoCompany?: string,
  _cargoTrackingNo?: string
): string => {
  const cleanPhone = formatPhoneForWhatsApp(phone);
  const trackingLink = getCustomerTrackingUrl(trackingCode);

  const trimmedName = (fullName ?? '').trim();
  const lowerName = trimmedName.toLocaleLowerCase('tr-TR');
  const hitapliMusteriAdi = trimmedName
    ? (lowerName.endsWith('bey') || lowerName.endsWith('hanım')
        ? trimmedName
        : `${trimmedName} Bey`)
    : 'Müşterimiz';

  const cihazAdi = deviceName?.trim() || 'EWatt Şarj Cihazı';

  const message = `Merhaba Sayın *${hitapliMusteriAdi}*,

*${cihazAdi}* cihazınız teknik servisimize ulaşmıştır. Güncel servis durumunu ve kargo bilgilerini aşağıdaki bağlantıdan canlı olarak takip edebilirsiniz:

${trackingLink}

Memnuniyetiniz bizim için değerlidir, iyi günler dileriz.
*EWATT Teknik Servis*`;

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
};

export const resetToSampleData = (): DeviceRecord[] => {
  saveDevices(INITIAL_RECORDS);
  return INITIAL_RECORDS;
};

export function formatEkleyen(name?: string | null, dateStr?: string | null): string {
  const author = (name && name.trim()) ? name.trim() : 'Bilinmiyor';
  // Tüm ekranlarda aynı Türkiye standardı: GG.AA.YYYY SS:DD (Europe/Istanbul).
  const formattedDate = (dateStr ? formatDateTimeTR(dateStr, '') : '') ||
    formatDateTimeTR(new Date());
  return `Ekleyen: ${author} - ${formattedDate}`;
}

