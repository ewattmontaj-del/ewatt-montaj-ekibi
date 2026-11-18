// Stok & üretim modülü veri katmanı.
// Tüm stok değişiklikleri Supabase RPC fonksiyonları üzerinden yapılır:
//   stok_uretim_kaydet_v2      -> hazır stok üretimi / seri takipsiz müşteri çıkışı
//   stok_musteri_cihaz_cikis   -> seri takipli müşteriye cihaz çıkışı
//   stok_hazir_cihaz_cikis     -> hazır cihaz stoğundan müşteriye çıkış (parça düşümü yok)
//   stok_hareket_ekle          -> stok girişi / sayım düzeltmesi
// stok_parts.stok alanına uygulamadan doğrudan yazılmaz.
import { supabase } from '../supabaseClient';
import {
  BottleneckPart,
  BulkDeviceExitResult,
  BulkProductionResult,
  ModelBottleneck,
  PartSaleResult,
  ProductionResult,
  StokBomItem,
  StokCihaz,
  StokHareket,
  StokIslem,
  StokKoliTipi,
  StokModel,
  StokPart,
  StockCorrectionResult,
} from './types';

export interface BomRow extends StokBomItem {
  stok_parts?: StokPart | null;
}

export interface PartInput {
  ad: string;
  tur: string;
  birim: string;
  kritik_esik: number;
  renge_bagli: boolean;
}

export interface ModelInput {
  kisa_ad: string;
  tam_ad: string;
  kategori: string;
  hedef_stok: number;
}

export interface ProductionPayload {
  modelId: string;
  hedef: 'musteriye' | 'hazir_stok';
  musteriAdi?: string;
  notMetni?: string;
  renk?: string | null;
  kalemler: { part_id: string; miktar: number }[];
  olusturan?: string;
  fisTarihi?: string;
  seriTakip?: boolean;
}

export interface BulkProductionPayload {
  modelId: string;
  /** Üretilecek cihaz sayısı (en az 1). */
  adet: number;
  renk?: string | null;
  notMetni?: string;
  /** Toplam düşülecek parçalar: reçete miktarı × cihaz sayısı. */
  kalemler: { part_id: string; miktar: number }[];
  olusturan?: string;
  seriTakip?: boolean;
}

export interface CustomerDevicePayload {
  modelId: string;
  seriNo: string;
  musteriAdi: string;
  fisTarihi: string;
  notMetni?: string;
  olusturan?: string;
}

export interface ReadyDeviceOutputPayload {
  /** Seri takipsiz çıkışta zorunlu; seri takipli çıkışta yok sayılır. */
  modelId?: string | null;
  /** Seri takipli çıkışta dolu olur. */
  seriNo?: string | null;
  musteriAdi: string;
  notMetni?: string;
}

export interface BulkDeviceExitPayload {
  /** Seri takipsiz çıkışta zorunlu; seri takipli çıkışta yok sayılır. */
  modelId?: string | null;
  /** Seri takipli çıkışta dolu; seri takipsizde null. */
  seriNolar?: string[] | null;
  /** Çıkış adedi (en az 1). Seri listesi doluysa uzunluğu ile eşleşmelidir. */
  adet: number;
  musteriAdi: string;
  notMetni?: string;
}

export interface StockCorrectionPayload {
  /** Seri takipsiz düzeltmede zorunlu; seri takipli düzeltmede seri kaydından alınır. */
  modelId?: string | null;
  /** Boşsa seri takipsiz düzeltme yapılır. */
  seriNo?: string | null;
  /** Seri takipsizde en az 1; seri takiplide 1 kabul edilir. */
  adet: number;
  sebep: string;
  aciklama?: string | null;
}

export interface PartSalePayload {
  musteriAdi: string;
  teslimEden: string;
  notMetni?: string;
  /** Renk bilgisi kullanılmaz; her satır parça + miktar. */
  kalemler: { part_id: string; miktar: number }[];
}

function fail(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

/**
 * Kısa model adını tek biçime getirir.
 * "Wallbox-22E", "wallbox 22e", "WB-22E", "WB22E" -> "WB-22E"
 */
export function normalizeKisaAd(value: string): string {
  let s = (value || '').trim().toUpperCase();
  s = s
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C');
  s = s.replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  s = s.replace(/^WALLBOX-?/, 'WB-');
  s = s.replace(/^WB-?/, 'WB-');
  s = s.replace(/^WB(\d)/, 'WB-$1');
  return s.replace(/^-+|-+$/g, '');
}

// ---------------------------------------------------------------- PARÇALAR

export async function fetchParts(includeInactive = true): Promise<StokPart[]> {
  let query = supabase.from('stok_parts').select('*').order('ad', { ascending: true });
  if (!includeInactive) query = query.eq('aktif', true);
  const { data, error } = await query;
  if (error) fail(error, 'Parçalar yüklenemedi.');
  return (data || []) as StokPart[];
}

export async function createPart(input: PartInput): Promise<StokPart> {
  const { data, error } = await supabase
    .from('stok_parts')
    // Yeni parça her zaman 0 stokla açılır; stok girişi hareket olarak eklenir.
    .insert({ ...input, ad: input.ad.trim(), stok: 0 })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Bu parça adı zaten kayıtlı.');
    fail(error, 'Parça eklenemedi.');
  }
  return data as StokPart;
}

export async function updatePart(id: string, input: PartInput): Promise<StokPart> {
  const { data, error } = await supabase
    .from('stok_parts')
    .update({ ...input, ad: input.ad.trim() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Bu parça adı zaten kayıtlı.');
    fail(error, 'Parça güncellenemedi.');
  }
  return data as StokPart;
}

export async function setPartActive(id: string, aktif: boolean): Promise<void> {
  const { error } = await supabase.from('stok_parts').update({ aktif }).eq('id', id);
  if (error) fail(error, 'Parça durumu güncellenemedi.');
}

/** Stok girişi / sayım düzeltmesi. Negatif miktar düşüş anlamına gelir. */
export async function stockEntry(
  partId: string,
  miktar: number,
  neden: 'giris' | 'sayim',
  olusturan?: string
): Promise<number> {
  const { data, error } = await supabase.rpc('stok_hareket_ekle', {
    p_part_id: partId,
    p_miktar: miktar,
    p_neden: neden,
    p_olusturan: olusturan || null,
  });
  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Stok fonksiyonları bulunamadı. supabase/stok_schema.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.'
      );
    }
    fail(error, 'Stok hareketi kaydedilemedi.');
  }
  return Number(data ?? 0);
}

// ---------------------------------------------------------------- MODELLER

export async function fetchModels(includeInactive = true): Promise<StokModel[]> {
  let query = supabase.from('stok_models').select('*').order('kisa_ad', { ascending: true });
  if (!includeInactive) query = query.eq('aktif', true);
  const { data, error } = await query;
  if (error) fail(error, 'Modeller yüklenemedi.');
  return (data || []) as StokModel[];
}

export async function createModel(input: ModelInput): Promise<StokModel> {
  const kisaAd = normalizeKisaAd(input.kisa_ad);
  if (!kisaAd) throw new Error('Kısa ad geçersiz.');
  const { data, error } = await supabase
    .from('stok_models')
    .insert({
      kisa_ad: kisaAd,
      tam_ad: input.tam_ad.trim() || null,
      kategori: input.kategori,
      hedef_stok: input.hedef_stok,
      hazir_stok: 0,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Bu kısa ad zaten kayıtlı.');
    fail(error, 'Model eklenemedi.');
  }
  return data as StokModel;
}

export async function updateModel(id: string, input: ModelInput): Promise<StokModel> {
  const kisaAd = normalizeKisaAd(input.kisa_ad);
  if (!kisaAd) throw new Error('Kısa ad geçersiz.');
  const { data, error } = await supabase
    .from('stok_models')
    .update({
      kisa_ad: kisaAd,
      tam_ad: input.tam_ad.trim() || null,
      kategori: input.kategori,
      hedef_stok: input.hedef_stok,
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Bu kısa ad zaten kayıtlı.');
    fail(error, 'Model güncellenemedi.');
  }
  return data as StokModel;
}

export async function setModelActive(id: string, aktif: boolean): Promise<void> {
  const { error } = await supabase.from('stok_models').update({ aktif }).eq('id', id);
  if (error) fail(error, 'Model durumu güncellenemedi.');
}

// ---------------------------------------------------------------- REÇETE

export async function fetchAllBom(): Promise<BomRow[]> {
  const { data, error } = await supabase
    .from('stok_bom')
    .select('*, stok_parts(*)')
    .order('model_id', { ascending: true });
  if (error) fail(error, 'Reçeteler yüklenemedi.');
  return (data || []) as BomRow[];
}

export async function saveBom(
  modelId: string,
  items: { part_id: string; miktar: number }[]
): Promise<void> {
  const cleanMap = new Map<string, { model_id: string; part_id: string; miktar: number }>();
  for (const item of items) {
    if (!item.part_id || item.miktar <= 0) continue;
    cleanMap.set(item.part_id, {
      model_id: modelId,
      part_id: item.part_id,
      miktar: Math.round(item.miktar),
    });
  }
  const clean = Array.from(cleanMap.values());

  const existing = (await fetchAllBom()).filter((b) => b.model_id === modelId);
  const keep = new Set(clean.map((i) => i.part_id));
  const removeIds = existing.filter((e) => !keep.has(e.part_id)).map((e) => e.id);

  if (clean.length > 0) {
    const { error } = await supabase
      .from('stok_bom')
      .upsert(clean, { onConflict: 'model_id,part_id' });
    if (error) fail(error, 'Reçete kaydedilemedi.');
  }

  if (removeIds.length > 0) {
    const { error } = await supabase.from('stok_bom').delete().in('id', removeIds);
    if (error) fail(error, 'Reçeteden çıkarılan parçalar silinemedi.');
  }
}

// ---------------------------------------------------------------- KOLİ TİPLERİ

export async function fetchBoxTypes(): Promise<StokKoliTipi[]> {
  const { data, error } = await supabase
    .from('stok_koli_tipleri')
    .select('*, stok_parts(ad, tur)')
    .order('ad', { ascending: true });
  if (error) fail(error, 'Koli tipleri yüklenemedi.');
  return (data || []) as StokKoliTipi[];
}

export async function createBoxType(ad: string, partId: string): Promise<void> {
  const { error } = await supabase
    .from('stok_koli_tipleri')
    .insert({ ad: ad.trim(), part_id: partId });
  if (error) {
    if (error.code === '23505') throw new Error('Bu koli tipi adı zaten kayıtlı.');
    fail(error, 'Koli tipi eklenemedi.');
  }
}

export async function updateBoxType(id: string, ad: string, partId: string): Promise<void> {
  const { error } = await supabase
    .from('stok_koli_tipleri')
    .update({ ad: ad.trim(), part_id: partId })
    .eq('id', id);
  if (error) {
    if (error.code === '23505') throw new Error('Bu koli tipi adı zaten kayıtlı.');
    fail(error, 'Koli tipi güncellenemedi.');
  }
}

export async function deleteBoxType(id: string): Promise<void> {
  const { error } = await supabase.from('stok_koli_tipleri').delete().eq('id', id);
  if (error) fail(error, 'Koli tipi silinemedi.');
}

// ---------------------------------------------------------------- ÜRETİM / ÇIKIŞ

export async function produce(payload: ProductionPayload): Promise<ProductionResult> {
  const { data, error } = await supabase.rpc('stok_uretim_kaydet_v2', {
    p_model_id: payload.modelId,
    p_hedef: payload.hedef,
    p_musteri_adi: payload.musteriAdi?.trim() || null,
    p_not_metni: payload.notMetni?.trim() || null,
    p_renk: payload.renk || null,
    p_kalemler: payload.kalemler,
    p_olusturan: payload.olusturan || null,
    // Fiş numarası kullanıcıdan alınmaz; RPC her zaman kendisi üretir.
    p_fatura_no: null,
    p_fatura_tarihi: payload.fisTarihi || null,
    p_seri_takip: payload.seriTakip !== false,
  });
  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Stok fonksiyonları bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema.sql, supabase/stok_schema_v2_v3.sql ve supabase/stok_schema_v4_fis.sql dosyalarını çalıştırın.'
      );
    }
    fail(error, 'Üretim kaydı oluşturulamadı.');
  }
  return (data || {}) as ProductionResult;
}

/**
 * Çoklu cihaz üretimi: tek RPC / tek transaction.
 * Parça düşümü toplam miktar üzerinden yapılır; her cihaz için seri üretilir.
 */
export async function bulkProduce(payload: BulkProductionPayload): Promise<BulkProductionResult> {
  const adet = Math.max(1, Math.floor(payload.adet || 1));

  const { data, error } = await supabase.rpc('stok_toplu_uretim_kaydet', {
    p_model_id: payload.modelId,
    p_adet: adet,
    p_renk: payload.renk || null,
    p_not_metni: payload.notMetni?.trim() || null,
    p_kalemler: payload.kalemler,
    p_olusturan: payload.olusturan || null,
    p_seri_takip: payload.seriTakip !== false,
  });

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Toplu üretim fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v6_toplu_uretim.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Toplu üretim kaydı oluşturulamadı.');
  }

  const result = (data || {}) as Partial<BulkProductionResult>;
  return {
    islem_id: result.islem_id || '',
    adet: result.adet ?? adet,
    seri_no: result.seri_no ?? null,
    seri_nolar: Array.isArray(result.seri_nolar) ? result.seri_nolar : [],
    cihaz_id: result.cihaz_id ?? null,
    cihaz_idler: Array.isArray(result.cihaz_idler) ? result.cihaz_idler : [],
    kalem_sayisi: result.kalem_sayisi ?? 0,
    fatura_no: result.fatura_no ?? null,
  };
}

/**
 * Seri takipli müşteriye cihaz çıkışı.
 * Cihazı 'musteride' durumuna alır, hazır stoğu bir azaltır ve satış hareketi yazar.
 */
export async function customerDeviceOutput(
  payload: CustomerDevicePayload
): Promise<ProductionResult> {
  const { data, error } = await supabase.rpc('stok_musteri_cihaz_cikis', {
    p_model_id: payload.modelId,
    p_seri_no: payload.seriNo.trim(),
    p_musteri_adi: payload.musteriAdi.trim(),
    // Fiş numarası kullanıcıdan alınmaz; RPC her zaman kendisi üretir.
    p_fatura_no: null,
    p_fatura_tarihi: payload.fisTarihi || null,
    p_not_metni: payload.notMetni?.trim() || null,
    p_olusturan: payload.olusturan || null,
  });
  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Müşteri çıkış fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v2_v3.sql ve supabase/stok_schema_v4_fis.sql dosyalarını çalıştırın.'
      );
    }
    fail(error, 'Müşteri çıkışı kaydedilemedi.');
  }
  return (data || {}) as ProductionResult;
}

/**
 * Hazır cihaz stoğundan müşteriye çıkış.
 * Parça düşümü yapmaz; yalnızca hazır cihazı/stok adedini azaltır.
 * Seri verilmişse model seri kaydından alınır.
 */
export async function readyDeviceOutput(
  payload: ReadyDeviceOutputPayload
): Promise<ProductionResult> {
  const { data, error } = await supabase.rpc('stok_hazir_cihaz_cikis', {
    p_model_id: payload.seriNo?.trim() ? null : payload.modelId || null,
    p_seri_no: payload.seriNo?.trim() || null,
    p_musteri_adi: payload.musteriAdi.trim(),
    p_not: payload.notMetni?.trim() || null,
  });
  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Hazır cihaz çıkış fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v5_hazir_cikis.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Hazır cihaz çıkışı kaydedilemedi.');
  }
  return (data || {}) as ProductionResult;
}

/**
 * Hazır cihaz stoğundan adetli (çoklu) müşteri çıkışı.
 * Tek RPC / tek transaction; tek fiş üretir, parça stoğuna dokunmaz.
 * Seri listesi doluysa model seri kayıtlarından alınır.
 */
export async function readyDeviceBulkOutput(
  payload: BulkDeviceExitPayload
): Promise<BulkDeviceExitResult> {
  const adet = Math.max(1, Math.floor(payload.adet || 1));
  const seriNolar =
    payload.seriNolar && payload.seriNolar.length > 0
      ? payload.seriNolar.map((seri) => seri.trim()).filter(Boolean)
      : null;

  const { data, error } = await supabase.rpc('stok_hazir_cihaz_toplu_cikis', {
    p_model_id: seriNolar ? null : payload.modelId || null,
    p_seri_nolar: seriNolar,
    p_adet: adet,
    p_musteri_adi: payload.musteriAdi.trim(),
    p_not: payload.notMetni?.trim() || null,
  });

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Toplu cihaz çıkış fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v7_toplu_cikis.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Hazır cihaz çıkışı kaydedilemedi.');
  }

  const result = (data || {}) as Partial<BulkDeviceExitResult>;
  return {
    islem_id: result.islem_id || '',
    adet: result.adet ?? adet,
    seri_nolar: Array.isArray(result.seri_nolar) ? result.seri_nolar : [],
    seri_no: result.seri_no ?? null,
    cihaz_id: result.cihaz_id ?? null,
    model_id: result.model_id ?? null,
    kalem_sayisi: result.kalem_sayisi ?? 0,
    fatura_no: result.fatura_no ?? null,
  };
}

/**
 * Hazır cihaz düzeltmesi (kayıp / hurda / sayım farkı).
 * Müşteriye çıkış değildir: fiş oluşturmaz, stok_parts'a dokunmaz.
 * Tek RPC / tek transaction; seri verilmişse cihaz 'duzeltildi' olur.
 */
export async function correctReadyDevice(
  payload: StockCorrectionPayload
): Promise<StockCorrectionResult> {
  const seriNo = payload.seriNo?.trim() || null;
  const adet = seriNo ? 1 : Math.max(1, Math.floor(payload.adet || 1));

  const { data, error } = await supabase.rpc('stok_duzeltme_yap', {
    p_model_id: seriNo ? null : payload.modelId || null,
    p_seri_no: seriNo,
    p_adet: adet,
    p_sebep: payload.sebep.trim(),
    p_aciklama: payload.aciklama?.trim() || null,
  });

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Düzeltme fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v8_duzeltme.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Hazır cihaz düzeltmesi kaydedilemedi.');
  }

  const result = (data || {}) as Partial<StockCorrectionResult>;
  return {
    model_id: result.model_id ?? null,
    seri_no: result.seri_no ?? null,
    cihaz_id: result.cihaz_id ?? null,
    adet: result.adet ?? adet,
    sebep: result.sebep ?? null,
    aciklama: result.aciklama ?? null,
  };
}

/**
 * Parça satışı: seçilen parçaları tek transaction'da stoktan düşer ve tek fiş üretir.
 * Cihaz sayacına (hazir_stok) ve stok_cihazlar kayıtlarına dokunmaz.
 */
export async function sellParts(payload: PartSalePayload): Promise<PartSaleResult> {
  const kalemler = payload.kalemler
    .map((item) => ({ part_id: item.part_id, miktar: Math.floor(item.miktar || 0) }))
    .filter((item) => item.part_id && item.miktar >= 1);

  const { data, error } = await supabase.rpc('stok_parca_satis_kaydet', {
    p_musteri_adi: payload.musteriAdi.trim(),
    p_teslim_eden: payload.teslimEden.trim(),
    p_not: payload.notMetni?.trim() || null,
    p_kalemler: kalemler,
  });

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Parça satışı fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v10_parca_satis.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Parça satışı kaydedilemedi.');
  }

  const result = (data || {}) as Partial<PartSaleResult>;
  return {
    islem_id: result.islem_id || '',
    kalem_sayisi: result.kalem_sayisi ?? kalemler.length,
    toplam_adet: result.toplam_adet ?? kalemler.reduce((sum, item) => sum + item.miktar, 0),
    fatura_no: result.fatura_no ?? null,
  };
}

// ---------------------------------------------------------------- CİHAZLAR / HAREKETLER

export async function fetchDevices(limit = 300): Promise<StokCihaz[]> {
  const { data, error } = await supabase
    .from('stok_cihazlar')
    .select('*, stok_models(kisa_ad, tam_ad)')
    .order('uretim_tarihi', { ascending: false })
    .limit(limit);
  if (error) fail(error, 'Cihazlar yüklenemedi.');
  return (data || []) as StokCihaz[];
}

/** Müşteriye çıkışta seçilebilecek, hazır stoktaki seri numaralı cihazlar. */
export async function fetchAvailableDevices(modelId: string): Promise<StokCihaz[]> {
  const { data, error } = await supabase
    .from('stok_cihazlar')
    .select('*, stok_models(kisa_ad, tam_ad)')
    .eq('model_id', modelId)
    .eq('durum', 'hazir_stok')
    .order('uretim_tarihi', { ascending: true });
  if (error) fail(error, 'Hazır cihazlar yüklenemedi.');
  return (data || []) as StokCihaz[];
}

/** Barkod okutma / seri no araması için tek cihaz sorgusu. */
export async function findDeviceBySerial(seriNo: string): Promise<StokCihaz | null> {
  const { data, error } = await supabase
    .from('stok_cihazlar')
    .select('*, stok_models(kisa_ad, tam_ad)')
    .eq('seri_no', seriNo.trim())
    .maybeSingle();
  if (error) fail(error, 'Seri no sorgulanamadı.');
  return (data as StokCihaz) || null;
}

export async function fetchMovements(limit = 200): Promise<StokHareket[]> {
  const { data, error } = await supabase
    .from('stok_hareketler')
    .select('*, stok_parts(ad), stok_models(kisa_ad)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error, 'Stok hareketleri yüklenemedi.');
  return (data || []) as StokHareket[];
}

export async function fetchTransactions(limit = 100): Promise<StokIslem[]> {
  const { data, error } = await supabase
    .from('stok_islemler')
    .select('*, stok_models(kisa_ad, tam_ad), stok_islem_kalemleri(*, stok_parts(ad, birim))')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error, 'İşlemler yüklenemedi.');
  return (data || []) as StokIslem[];
}

// ---------------------------------------------------------------- KRİTİK ÖZET

export function computeBottlenecks(
  models: StokModel[],
  bom: BomRow[],
  parts: StokPart[]
): ModelBottleneck[] {
  const partById = new Map(parts.map((p) => [p.id, p]));

  return models.map((model) => {
    const shortages: BottleneckPart[] = [];
    for (const row of bom) {
      if (row.model_id !== model.id) continue;
      const part = row.stok_parts || partById.get(row.part_id);
      if (!part) continue;
      const missing = Math.max(0, row.miktar - part.stok);
      if (missing > 0) {
        shortages.push({
          part,
          required: row.miktar,
          available: part.stok,
          missing,
        });
      }
    }
    shortages.sort((a, b) => b.missing - a.missing);
    return { model, shortages };
  });
}
