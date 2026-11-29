/**
 * KARGO / SEVKİYAT API YARDIMCILARI
 * ------------------------------------------------------------------
 * Normalde kargo durum geçişleri Express sunucusundaki
 * /api/shipping/* uç noktaları üzerinden yapılır.
 *
 * Netlify'da Express sunucusu çalışmadığı için (statik yayın) bu uçlar
 * yoktur. Yalnızca Netlify üretim ortamında devreye giren bir yedek yol
 * ile aynı doğrulama ve yazma işlemleri doğrudan Supabase client üzerinden
 * yapılır. Böylece kargo akışı (mark-shipped / mark-received) bozulmaz.
 *
 * Yedek yol koşulu: import.meta.env.PROD && hostname netlify.app içeriyor.
 */

import { supabase } from '../supabaseClient';
import { logAction } from './access';
import { getSupabaseAuthHeaders } from './apiAuth';
import { notifyApp } from './appNotifications';

export interface MarkShippedPayload {
  deviceId: string;
  carrier: string;
  trackingNumber: string;
}

export interface MarkShippedResult {
  ok: boolean;
  status: string;
  carrier: string;
  trackingNumber: string;
  shippedAt: string;
}

export interface MarkReceivedResult {
  ok: boolean;
  status: string;
  receivedAt: string;
  deliveredDate: string;
}

/** API'nin bu ortamda bulunmadığını (404 / ağ hatası / SPA HTML yanıtı) belirtir. */
class ApiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiUnavailableError';
  }
}

const NETLIFY_DIRECT_SUPABASE =
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  window.location.hostname.includes('netlify.app');

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let response: Response;

  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await getSupabaseAuthHeaders()) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiUnavailableError('network');
  }

  // Netlify SPA fallback'i bilinmeyen /api yollarını index.html (200 HTML)
  // olarak döndürebilir. Bu durum da "uç nokta yok" sayılır.
  const contentType = response.headers.get('content-type') || '';
  let payload: any = null;

  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      // JSON bekleniyordu ama okunamadı.
    }
  } else {
    try {
      await response.text();
    } catch {
      // Yanıt gövdesi okunamadı; aşağıdaki genel hata kullanılır.
    }
  }

  if (!response.ok) {
    if (response.status === 404) throw new ApiUnavailableError('404');
    throw new Error(
      (payload && typeof payload.error === 'string' && payload.error) ||
        'İşlem tamamlanamadı. Lütfen tekrar deneyin.'
    );
  }

  if (!payload || typeof payload !== 'object' || payload.ok !== true) {
    throw new ApiUnavailableError('invalid-response');
  }

  return payload as T;
}

// ================= NETLIFY YEDEK YOLU (DOĞRUDAN SUPABASE) =================

const SHIPPING_DB_READY = 'ready';
const SHIPPING_DB_IN_TRANSIT = 'kargoda';
const SHIPPING_DB_DELIVERED = 'delivered';

const SHIPPING_READY_VALUES = new Set([SHIPPING_DB_READY, 'teslime hazır']);
const SHIPPING_IN_TRANSIT_VALUES = new Set([SHIPPING_DB_IN_TRANSIT, 'kargoda']);

function normalizeDeviceStatus(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

/** Migration henüz çalıştırılmadıysa yeni kolonların eksik olduğunu anlar. */
function isMissingShippingColumn(error: any): boolean {
  const message = String(error?.message || '');
  return (
    error?.code === '42703' ||
    /shipping_carrier|tracking_number|shipped_at|received_at/i.test(message)
  );
}

/** Yeni kolonlar yoksa eski (Türkçe) kolonlarla geriye dönük uyumlu yazar. */
async function updateDeviceWithLegacyFallback(
  deviceId: string,
  fullUpdates: Record<string, unknown>,
  legacyUpdates: Record<string, unknown>
): Promise<void> {
  let { error } = await supabase.from('devices').update(fullUpdates).eq('id', deviceId);

  if (error && isMissingShippingColumn(error)) {
    console.warn('Shipping columns missing; legacy columns are used:', error.message);
    const retry = await supabase.from('devices').update(legacyUpdates).eq('id', deviceId);
    error = retry.error;
  }

  if (error) throw error;
}

async function markShippedViaSupabase(payload: MarkShippedPayload): Promise<MarkShippedResult> {
  const deviceId = String(payload.deviceId ?? '').trim();
  const carrier = String(payload.carrier ?? '').trim();
  const trackingNumber = String(payload.trackingNumber ?? '').trim();

  if (!deviceId) throw new Error('Cihaz kimliği (deviceId) zorunludur.');
  if (!carrier) throw new Error('Lütfen kargo firmasını seçiniz.');
  if (!trackingNumber) throw new Error('Lütfen kargo takip numarasını giriniz.');

  const { data: device, error: readError } = await supabase
    .from('devices')
    .select('id, durum, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  if (readError) throw readError;
  if (!device) throw new Error('Cihaz kaydı bulunamadı.');
  if (!SHIPPING_READY_VALUES.has(normalizeDeviceStatus(device.durum))) {
    throw new Error(
      'Cihaz "Kargoda" durumuna yalnızca "Teslime Hazır" aşamasındayken geçirilebilir.'
    );
  }

  const shippedAt = new Date().toISOString();

  await updateDeviceWithLegacyFallback(
    deviceId,
    {
      durum: SHIPPING_DB_IN_TRANSIT,
      shipping_carrier: carrier,
      tracking_number: trackingNumber,
      shipped_at: shippedAt,
      received_at: null,
      kargo_firmasi: carrier,
      kargo_takip_no: trackingNumber,
      teslim_tarihi: null,
    },
    {
      durum: SHIPPING_DB_IN_TRANSIT,
      kargo_firmasi: carrier,
      kargo_takip_no: trackingNumber,
      teslim_tarihi: null,
    }
  );

  await logAction(
    'update',
    'devices',
    deviceId,
    { durum: device.durum },
    {
      durum: SHIPPING_DB_IN_TRANSIT,
      shipping_carrier: carrier,
      tracking_number: trackingNumber,
      shipped_at: shippedAt,
    }
  );

  const musteriAdi = String(
    (device as any).customers?.ad_soyad ||
      (device as any).customers?.full_name ||
      'Müşteri'
  );
  notifyApp({
    type: 'status',
    title: 'Kargo güncellendi',
    body: `${musteriAdi} • Kargoda`,
  });

  return {
    ok: true,
    status: 'Kargoda',
    carrier,
    trackingNumber,
    shippedAt,
  };
}

async function markReceivedViaSupabase(deviceIdRaw: string): Promise<MarkReceivedResult> {
  const deviceId = String(deviceIdRaw ?? '').trim();
  if (!deviceId) throw new Error('Cihaz kimliği (deviceId) zorunludur.');

  const { data: device, error: readError } = await supabase
    .from('devices')
    .select('id, durum, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  if (readError) throw readError;
  if (!device) throw new Error('Cihaz kaydı bulunamadı.');
  if (!SHIPPING_IN_TRANSIT_VALUES.has(normalizeDeviceStatus(device.durum))) {
    throw new Error(
      'Cihaz "Teslim Edildi" durumuna yalnızca "Kargoda" aşamasındayken geçirilebilir.'
    );
  }

  const receivedAt = new Date().toISOString();
  const deliveredDate = receivedAt.split('T')[0];

  await updateDeviceWithLegacyFallback(
    deviceId,
    {
      durum: SHIPPING_DB_DELIVERED,
      received_at: receivedAt,
      teslim_tarihi: receivedAt,
    },
    {
      durum: SHIPPING_DB_DELIVERED,
      teslim_tarihi: receivedAt,
    }
  );

  await logAction(
    'update',
    'devices',
    deviceId,
    { durum: device.durum },
    {
      durum: SHIPPING_DB_DELIVERED,
      received_at: receivedAt,
      note: 'Müşteri teslim onayı',
    }
  );

  return {
    ok: true,
    status: 'Teslim Edildi',
    receivedAt,
    deliveredDate,
  };
}

function rethrowApiError(error: unknown): never {
  if (error instanceof ApiUnavailableError) {
    throw new Error('Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.');
  }
  throw error;
}

/** Teslime Hazır -> Kargoda geçişi. */
export async function markShipped(payload: MarkShippedPayload): Promise<MarkShippedResult> {
  try {
    return await postJson<MarkShippedResult>('/api/shipping/mark-shipped', payload);
  } catch (error) {
    if (NETLIFY_DIRECT_SUPABASE && error instanceof ApiUnavailableError) {
      return markShippedViaSupabase(payload);
    }
    return rethrowApiError(error);
  }
}

/** Kargoda -> Teslim Edildi geçişi. */
export async function markReceived(deviceId: string): Promise<MarkReceivedResult> {
  try {
    return await postJson<MarkReceivedResult>('/api/shipping/mark-received', { deviceId });
  } catch (error) {
    if (NETLIFY_DIRECT_SUPABASE && error instanceof ApiUnavailableError) {
      return markReceivedViaSupabase(deviceId);
    }
    return rethrowApiError(error);
  }
}
