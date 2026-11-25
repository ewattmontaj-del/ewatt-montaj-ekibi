// Teknik servis kayıtlarını (devices tablosu) seri numarasına göre okur.
// Yeni kayıtlarda `seri_no` kolonu kullanılır; eski kayıtlarda seri numarası
// arıza / işlem notlarında geçiyor olabilir, o yüzden genel metin araması da yapılır.

import { loadDevices } from '../storage';
import { STATUS_MAP_FROM_DB, supabase } from '../supabaseClient';
import type { DeviceStatus } from '../types';
import { normalizeEwattSerial, serialLookupCandidates } from './serial';

export interface ServiceHistoryEntry {
  id: string;
  trackingCode: string;
  seriNo: string | null;
  fullName: string;
  brandModel: string;
  /** Geliş tarihi (YYYY-MM-DD). */
  receivedDate: string;
  /** Teslim tarihi (YYYY-MM-DD) veya boş. */
  deliveredDate: string;
  status: DeviceStatus;
  /** Teslim edildi / hâlâ serviste gibi görünen etiket. */
  statusLabel: string;
  tamamlandi: boolean;
  complaint: string;
  replacedParts: string;
  technician: string;
  customerName: string;
  /** customers tablosundan (veya eski kayıt kolonlarından) gelen iletişim bilgileri. */
  phone: string;
  email: string;
}

export interface ServiceHistorySummary {
  seriNo: string;
  /** Bu seriye ait bulunan tüm servis kayıtları (eskiden yeniye). */
  kayitlar: ServiceHistoryEntry[];
  toplam: number;
  tamamlanan: number;
  acik: number;
  /** Son geliş tarihi (GG.AA.YYYY gösterimi modalda yapılır). */
  sonGelis: string | null;
}

const SERI_KOLONLARI = [
  'seri_no',
  'seriNo',
  'serial_no',
  'serialNumber',
  'device_serial',
  'cihaz_seri_no',
];

type Kayit = Record<string, any>;

function metin(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function tarih(value: unknown): string {
  const text = metin(value);
  if (!text) return '';
  return text.split('T')[0].slice(0, 10);
}

function seriEslesiyor(kayit: Kayit, adaylar: string[]): boolean {
  const normalize = (value: string) => normalizeEwattSerial(value) || value.trim().toUpperCase();

  for (const kolon of SERI_KOLONLARI) {
    const value = metin(kayit[kolon]);
    if (!value) continue;
    const normalized = normalize(value);
    if (adaylar.some((aday) => normalize(aday) === normalized)) return true;
  }

  // Eski kayıtlarda seri; arıza / yapılan işlem / not alanlarının içinde yazılı olabilir.
  const icindeVar = (value: unknown): boolean => {
    if (value == null) return false;
    if (typeof value === 'string' || typeof value === 'number') {
      const text = String(value).toUpperCase();
      return adaylar.some((aday) => text.includes(aday.toUpperCase()));
    }
    if (Array.isArray(value)) return value.some(icindeVar);
    if (typeof value === 'object') return Object.values(value as Kayit).some(icindeVar);
    return false;
  };
  return Object.entries(kayit).some(([key, value]) => key !== 'customers' && icindeVar(value));
}

function statusFromRow(kayit: Kayit): DeviceStatus {
  const raw =
    metin(kayit.durum) ||
    metin(kayit.status) ||
    metin(kayit.service_status) ||
    'received';
  return (STATUS_MAP_FROM_DB[raw] as DeviceStatus) || 'Teslim Alındı';
}

function entryFromRow(kayit: Kayit): ServiceHistoryEntry {
  const musteri = kayit.customers && typeof kayit.customers === 'object' ? (kayit.customers as Kayit) : {};
  const status = statusFromRow(kayit);
  const deliveredDate =
    tarih(kayit.received_at) ||
    tarih(kayit.teslim_tarihi) ||
    tarih(kayit.delivered_at) ||
    tarih(kayit.deliveredDate);

  return {
    id: String(kayit.id || kayit.takip_no || ''),
    trackingCode: metin(kayit.takip_no),
    seriNo: metin(kayit.seri_no || kayit.seriNo || kayit.serial_no || kayit.device_serial) || null,
    fullName:
      metin(musteri.ad_soyad) ||
      metin(musteri.full_name) ||
      metin(kayit.musteri_adi) ||
      metin(kayit.ad_soyad) ||
      'İsimsiz Müşteri',
    customerName: metin(musteri.ad_soyad) || metin(musteri.full_name) || metin(kayit.musteri_adi),
    brandModel:
      metin(kayit.marka_model) ||
      metin(kayit.brand_model) ||
      metin(kayit.model) ||
      metin(kayit.cihaz_adi),
    receivedDate:
      tarih(kayit.received_at) ||
      tarih(kayit.teslim_alma_tarihi) ||
      tarih(kayit.created_at) ||
      tarih(kayit.receivedDate),
    deliveredDate,
    status,
    statusLabel: status,
    tamamlandi: status === 'Teslim Edildi' || Boolean(deliveredDate),
    complaint: metin(kayit.ariza || kayit.complaint),
    replacedParts: metin(kayit.yapilan_islem || kayit.replacedParts),
    technician:
      metin(kayit.teknisyen) ||
      metin(kayit.technician) ||
      metin(kayit.created_by_name) ||
      metin(kayit.createdByName) ||
      metin(kayit.created_by),
    phone:
      metin(musteri.telefon) ||
      metin(musteri.phone) ||
      metin(musteri.telefon_no) ||
      metin(kayit.telefon) ||
      metin(kayit.phone),
    email:
      metin(musteri.email) ||
      metin(musteri.eposta) ||
      metin(musteri.e_mail) ||
      metin(musteri.mail) ||
      metin(kayit.email) ||
      metin(kayit.eposta) ||
      metin(kayit.e_mail) ||
      metin(kayit.mail),
  };
}

function ozetOlustur(seriNo: string, kayitlar: Kayit[], excludeId?: string): ServiceHistorySummary {
  const adaylar = serialLookupCandidates(seriNo);
  const entries = kayitlar
    .filter((kayit) => seriEslesiyor(kayit, adaylar))
    .map(entryFromRow)
    .filter((entry) => !excludeId || entry.id !== excludeId)
    .sort((a, b) => {
      const tarihKarsilastirma = a.receivedDate.localeCompare(b.receivedDate);
      return tarihKarsilastirma !== 0 ? tarihKarsilastirma : a.id.localeCompare(b.id);
    });

  const sonGelis = entries
    .map((entry) => entry.receivedDate)
    .filter(Boolean)
    .sort()
    .pop();

  return {
    seriNo,
    kayitlar: entries,
    toplam: entries.length,
    tamamlanan: entries.filter((entry) => entry.tamamlandi).length,
    acik: entries.filter((entry) => !entry.tamamlandi).length,
    sonGelis: sonGelis || null,
  };
}

/**
 * Seri numarasına ait teknik servis geçmişini döndürür.
 * `devices.seri_no` kolonu henüz yoksa hata fırlatmaz; mevcut kayıt metinlerinde arar.
 */
export async function lookupServiceHistoryBySerial(
  seriNoInput: string,
  excludeId?: string
): Promise<ServiceHistorySummary> {
  const adaylar = serialLookupCandidates(seriNoInput);
  const seriNo = normalizeEwattSerial(seriNoInput) || adaylar[0] || '';
  const bos: ServiceHistorySummary = {
    seriNo,
    kayitlar: [],
    toplam: 0,
    tamamlanan: 0,
    acik: 0,
    sonGelis: null,
  };
  if (!seriNo) return bos;

  try {
    const kayitlar: Kayit[] = [];
    const batchSize = 1000;
    for (let start = 0; start < 10000; start += batchSize) {
      const { data, error } = await supabase
        .from('devices')
        .select('*, customers(*)')
        .order('created_at', { ascending: false })
        .range(start, start + batchSize - 1);
      if (error) throw error;
      const sayfa = (data || []) as Kayit[];
      kayitlar.push(...sayfa);
      if (sayfa.length < batchSize) break;
    }
    return ozetOlustur(seriNo, kayitlar, excludeId);
  } catch (error) {
    console.warn('[serviceHistory] devices sorgusu yapılamadı, yerel kayıtlar kullanılıyor:', error);
    const yerel = loadDevices().map((record) => ({
      id: record.id,
      takip_no: record.trackingCode,
      seri_no: record.seriNo,
      durum: record.status,
      ariza: record.complaint,
      yapilan_islem: record.replacedParts,
      teknisyen: record.technician,
      created_by_name: record.createdByName,
      created_at: record.createdAt,
      received_at: record.receivedDate,
      teslim_tarihi: record.deliveredDate,
      musteri_adi: record.fullName,
      telefon: record.phone,
      email: record.email,
    }));
    return ozetOlustur(seriNo, yerel, excludeId);
  }
}
