import { supabase } from './supabaseClient';
import { logAction } from './lib/access';
import { getSupabaseAuthHeaders } from './lib/apiAuth';
import { bildirimGonder } from '../utils/bildirim';
import { notifyApp } from './lib/appNotifications';
import {
  DevicePriceRecord,
  StockMovementRecord,
  StockMovementType,
} from './types';

const STORAGE_KEY = 'ewatt_device_prices_cache_v1';

export function getCachedDevicePrices(): DevicePriceRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function setCachedDevicePrices(items: DevicePriceRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

/**
 * device_prices.id bigint'tir. Yerel önbellekte üretilen "dp_..." gibi
 * sahte kimlikler veritabanına yazılamaz; bu yüzden ayıklanır.
 */
function toNumericId(id: string | number | null | undefined): number | null {
  if (id === null || id === undefined) return null;
  const raw = String(id).trim();
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) ? num : null;
}

function mapSupabasePriceToRecord(item: any): DevicePriceRecord {
  const retailTaxRate = item.retail_tax_rate ?? item.retailTaxRate ?? 20;
  const retailPrice = Number(item.retail_price ?? item.retailPrice ?? item.price ?? 0);
  const retailPriceExclTax = item.retail_price_excl_tax ?? item.retailPriceExclTax ?? Math.round(retailPrice / (1 + retailTaxRate / 100));

  const dealerTaxRate = item.dealer_tax_rate ?? item.dealerTaxRate ?? 20;
  const dealerPrice = Number(item.dealer_price ?? item.dealerPrice ?? 0);
  const dealerPriceExclTax = item.dealer_price_excl_tax ?? item.dealerPriceExclTax ?? Math.round(dealerPrice / (1 + dealerTaxRate / 100));

  return {
    id: String(item.id),
    imageUrl: item.image_url || item.imageUrl || '',
    modelName: item.model_name || item.modelName || item.device_name || item.deviceName || '',
    power: item.power || '22 kW',
    phaseType: item.phase_type || item.phaseType || '3 Faz (Trifaze)',
    socketType: item.socket_type || item.socketType || 'Tip-2 Soketli (Kablosuz)',
    retailPrice,
    retailPriceExclTax,
    retailTaxRate,
    dealerPrice,
    dealerPriceExclTax,
    dealerTaxRate,
    stockStatus: item.stock_status || item.stockStatus || 'Var',
    updatedAt: item.updated_at || item.updatedAt || new Date().toISOString(),
    createdAt: item.created_at || item.createdAt || new Date().toISOString(),
    deviceName: item.device_name || item.deviceName || item.model_name || item.modelName || '',
    category: item.category || '',
    stock: Number(item.stock ?? 0),
    unit: item.unit || 'Adet',
  };
}

function mapSupabaseMovementToRecord(item: any): StockMovementRecord {
  return {
    id: String(item.id),
    devicePriceId: item.device_price_id != null ? String(item.device_price_id) : null,
    deviceName: item.device_name || '',
    movementType: (item.movement_type || 'consumption') as StockMovementType,
    quantity: Number(item.quantity ?? 0),
    note: item.note ?? null,
    createdBy: item.created_by ?? null,
    createdByName: item.created_by_name ?? null,
    createdAt: item.created_at || new Date().toISOString(),
  };
}

/**
 * Yerel Express sunucusuna ayna kayıt (sadece `npm run dev` / `start`).
 * Netlify'da bu uç nokta yoktur; index.html döndüğü için sessizce atlanır.
 */
async function mirrorToLocalServer(path: string, init: RequestInit): Promise<any | null> {
  try {
    const res = await fetch(path, {
      ...init,
      headers: {
        ...((init.headers as Record<string, string> | undefined) || {}),
        ...(await getSupabaseAuthHeaders()),
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// FİYAT LİSTESİ
// ---------------------------------------------------------------------------

export async function fetchDevicePricesApi(): Promise<DevicePriceRecord[]> {
  const { data, error } = await supabase
    .from('device_prices')
    .select('*')
    .order('created_at', { ascending: false });

  if (!error && Array.isArray(data)) {
    const mapped = data.map(mapSupabasePriceToRecord);
    setCachedDevicePrices(mapped);
    return mapped;
  }

  // Yerel Express yedeği (Netlify'da gerçek JSON dönmez, atlanır)
  const local = await mirrorToLocalServer('/api/device_prices', { method: 'GET' });
  if (Array.isArray(local)) {
    setCachedDevicePrices(local);
    return local;
  }

  if (error) {
    throw new Error(
      `Cihaz fiyatları Supabase'den okunamadı: ${error.message}` +
        (error.code === '42501'
          ? ' (Bu tablo için okuma yetkiniz yok.)'
          : error.code === 'PGRST205'
          ? ' (device_prices tablosu bulunamadı.)'
          : '')
    );
  }

  return getCachedDevicePrices();
}

export async function createDevicePriceApi(
  record: Omit<DevicePriceRecord, 'id' | 'updatedAt' | 'createdAt'>
): Promise<DevicePriceRecord> {
  const retailTaxRate = record.retailTaxRate ?? 20;
  const retailPrice = Number(record.retailPrice) || 0;
  const retailPriceExclTax = record.retailPriceExclTax !== undefined
    ? Number(record.retailPriceExclTax)
    : Math.round(retailPrice / (1 + retailTaxRate / 100));

  const dealerTaxRate = record.dealerTaxRate ?? 20;
  const dealerPrice = Number(record.dealerPrice) || 0;
  const dealerPriceExclTax = record.dealerPriceExclTax !== undefined
    ? Number(record.dealerPriceExclTax)
    : Math.round(dealerPrice / (1 + dealerTaxRate / 100));

  const stock = Math.max(0, Math.floor(Number(record.stock) || 0));
  const modelName = record.modelName.trim();

  const payload = {
    image_url: record.imageUrl.trim(),
    model_name: modelName,
    power: record.power,
    phase_type: record.phaseType,
    socket_type: record.socketType,
    retail_price: retailPrice,
    retail_price_excl_tax: retailPriceExclTax,
    retail_tax_rate: retailTaxRate,
    dealer_price: dealerPrice,
    dealer_price_excl_tax: dealerPriceExclTax,
    dealer_tax_rate: dealerTaxRate,
    stock_status: record.stockStatus,
    // --- stok modülü alanları ---
    device_name: modelName,
    category: record.category?.trim() || null,
    price: retailPrice,
    stock,
    unit: record.unit?.trim() || 'Adet',
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('device_prices')
    .insert([payload])
    .select()
    .single();

  if (error) {
    const hint = error.code === '42501'
      ? 'Bu işlem için yetkiniz yok (fiyat ekleme sadece Yönetici/Müdür).'
      : error.code === 'PGRST205'
      ? 'device_prices tablosu bulunamadı.'
      : '';
    throw new Error(`Cihaz eklenemedi: ${error.message}${hint ? ` — ${hint}` : ''}`);
  }

  const created = mapSupabasePriceToRecord(data);

  await logAction('create', 'device_prices', created.id, null, created as unknown as Record<string, unknown>);

  await bildirimGonder("fiyat", `${modelName} - ${retailPrice} TL`);

  // Yerel Express aynası (varsa)
  await mirrorToLocalServer('/api/device_prices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(created),
  });

  const cached = getCachedDevicePrices();
  setCachedDevicePrices([created, ...cached.filter((i) => i.id !== created.id)]);
  return created;
}

export async function updateDevicePriceApi(
  id: string,
  updates: Partial<Omit<DevicePriceRecord, 'id' | 'createdAt'>>
): Promise<DevicePriceRecord> {
  const dbUpdates: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (updates.imageUrl !== undefined) dbUpdates.image_url = updates.imageUrl.trim();
  if (updates.modelName !== undefined) {
    dbUpdates.model_name = updates.modelName.trim();
    dbUpdates.device_name = updates.modelName.trim();
  }
  if (updates.power !== undefined) dbUpdates.power = updates.power;
  if (updates.phaseType !== undefined) dbUpdates.phase_type = updates.phaseType;
  if (updates.socketType !== undefined) dbUpdates.socket_type = updates.socketType;
  if (updates.retailPrice !== undefined) {
    dbUpdates.retail_price = Number(updates.retailPrice);
    dbUpdates.price = Number(updates.retailPrice);
  }
  if (updates.retailPriceExclTax !== undefined) dbUpdates.retail_price_excl_tax = Number(updates.retailPriceExclTax);
  if (updates.retailTaxRate !== undefined) dbUpdates.retail_tax_rate = Number(updates.retailTaxRate);
  if (updates.dealerPrice !== undefined) dbUpdates.dealer_price = Number(updates.dealerPrice);
  if (updates.dealerPriceExclTax !== undefined) dbUpdates.dealer_price_excl_tax = Number(updates.dealerPriceExclTax);
  if (updates.dealerTaxRate !== undefined) dbUpdates.dealer_tax_rate = Number(updates.dealerTaxRate);
  if (updates.stockStatus !== undefined) dbUpdates.stock_status = updates.stockStatus;
  if (updates.category !== undefined) dbUpdates.category = updates.category.trim() || null;
  if (updates.unit !== undefined) dbUpdates.unit = updates.unit.trim() || 'Adet';
  if (updates.stock !== undefined) dbUpdates.stock = Math.max(0, Math.floor(Number(updates.stock) || 0));

  const numericId = toNumericId(id);

  // Yerel önbellekte üretilmiş (veritabanında olmayan) kayıt: sadece yerel güncelle
  if (numericId === null) {
    const cachedOnly = getCachedDevicePrices().map((item) =>
      item.id === id ? { ...item, ...updates, updatedAt: new Date().toISOString() } : item
    );
    setCachedDevicePrices(cachedOnly);
    const found = cachedOnly.find((i) => i.id === id);
    if (!found) throw new Error('Güncellenecek kayıt bulunamadı.');
    return found;
  }

  const { data: oldRow } = await supabase
    .from('device_prices')
    .select('*')
    .eq('id', numericId)
    .maybeSingle();

  const { data, error } = await supabase
    .from('device_prices')
    .update(dbUpdates)
    .eq('id', numericId)
    .select();

  if (error) {
    const hint = error.code === '42501'
      ? 'Bu işlem için yetkiniz yok (fiyat değiştirme sadece Yönetici/Müdür).'
      : '';
    throw new Error(`Güncellenemedi: ${error.message}${hint ? ` — ${hint}` : ''}`);
  }

  const updated = Array.isArray(data) && data.length > 0
    ? mapSupabasePriceToRecord(data[0])
    : null;

  if (updates.retailPrice !== undefined) {
    const cihazAdi = updated?.modelName || String(updates.modelName || oldRow?.model_name || 'Cihaz');
    const yeniFiyat = updated?.retailPrice ?? (Number(updates.retailPrice) || 0);
    notifyApp({
      type: 'status',
      title: 'Fiyat güncellendi',
      body: `${cihazAdi} • ${yeniFiyat} ₺`,
    });
  }

  await logAction(
    'update',
    'device_prices',
    String(numericId),
    oldRow as Record<string, unknown> | null,
    (updated as unknown as Record<string, unknown>) ?? null
  );

  await mirrorToLocalServer(`/api/device_prices/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });

  const cached = getCachedDevicePrices().map((item) =>
    item.id === id ? (updated || { ...item, ...updates, updatedAt: new Date().toISOString() }) : item
  );
  setCachedDevicePrices(cached);

  return updated || cached.find((i) => i.id === id)!;
}

export async function deleteDevicePriceApi(id: string): Promise<boolean> {
  const numericId = toNumericId(id);

  if (numericId !== null) {
    const { data: oldRow } = await supabase
      .from('device_prices')
      .select('*')
      .eq('id', numericId)
      .maybeSingle();

    const { error } = await supabase
      .from('device_prices')
      .delete()
      .eq('id', numericId);

    if (error) {
      const hint = error.code === '42501'
        ? 'Bu işlem için yetkiniz yok (silme sadece Yönetici/Müdür).'
        : '';
      throw new Error(`Silinemedi: ${error.message}${hint ? ` — ${hint}` : ''}`);
    }

    await logAction('delete', 'device_prices', String(numericId), oldRow as Record<string, unknown> | null, null);

    await mirrorToLocalServer(`/api/device_prices/${id}`, { method: 'DELETE' });
  }

  const cached = getCachedDevicePrices().filter((item) => item.id !== id);
  setCachedDevicePrices(cached);
  return true;
}

// ---------------------------------------------------------------------------
// STOK HAREKETLERİ (tüketim / stok girişi)
// ---------------------------------------------------------------------------

export interface CreateStockMovementInput {
  devicePriceId: string;
  deviceName?: string;
  movementType: StockMovementType;
  quantity: number;
  note?: string;
  createdByName?: string;
}

export async function createStockMovementApi(
  input: CreateStockMovementInput
): Promise<StockMovementRecord> {
  const numericId = toNumericId(input.devicePriceId);
  if (numericId === null) {
    throw new Error('Bu cihaz kaydı veritabanında bulunamadı. Sayfayı yenileyip tekrar deneyin.');
  }

  const quantity = Math.floor(Number(input.quantity));
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Miktar 1 veya daha büyük bir tam sayı olmalıdır.');
  }

  const payload = {
    device_price_id: numericId,
    device_name: input.deviceName?.trim() || null,
    movement_type: input.movementType,
    quantity,
    note: input.note?.trim() || null,
    created_by_name: input.createdByName?.trim() || null,
    // created_by GÖNDERİLMEZ: veritabanı auth.uid() ile doldurur.
    // RLS politikası created_by = auth.uid() şartını arar.
  };

  const { data, error } = await supabase
    .from('stock_movements')
    .insert([payload])
    .select()
    .single();

  if (error) {
    let message = error.message;
    if (error.code === '42501' || /row-level security/i.test(message)) {
      message =
        input.movementType === 'consumption'
          ? 'Tüketim kaydı için yetkiniz yok. Hesabınız onaylı mı kontrol edin.'
          : 'Stok girişi sadece Yönetici/Müdür tarafından yapılabilir.';
    } else if (error.code === 'PGRST205') {
      message = 'stock_movements tablosu bulunamadı.';
    } else if (error.code === '23514') {
      message = 'Miktar geçersiz (0’dan büyük olmalı).';
    }
    throw new Error(`Stok kaydı oluşturulamadı: ${message}`);
  }

  const movement = mapSupabaseMovementToRecord(data);
  await logAction('create', 'stock_movements', movement.id, null, movement as unknown as Record<string, unknown>);
  return movement;
}

export async function fetchStockMovementsApi(
  devicePriceId: string,
  limit = 10
): Promise<StockMovementRecord[]> {
  const numericId = toNumericId(devicePriceId);
  if (numericId === null) return [];

  const { data, error } = await supabase
    .from('stock_movements')
    .select('*')
    .eq('device_price_id', numericId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Stok hareketleri okunamadı: ${error.message}`);
  }

  return (data || []).map(mapSupabaseMovementToRecord);
}
