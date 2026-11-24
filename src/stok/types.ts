// Stok & üretim modülü tipleri.
// Tablo adları supabase/stok_schema.sql ile birebir aynıdır.

export interface StokPart {
  id: string;
  ad: string;
  tur: string;
  birim: string;
  stok: number;
  kritik_esik: number;
  renge_bagli: boolean;
  aktif: boolean;
  created_at?: string;
}

export interface StokModel {
  id: string;
  kisa_ad: string;
  tam_ad: string | null;
  kategori: string;
  hazir_stok: number;
  hedef_stok: number;
  aktif: boolean;
  created_at?: string;
}

export interface StokBomItem {
  id: string;
  model_id: string;
  part_id: string;
  miktar: number;
}

export interface StokKoliTipi {
  id: string;
  ad: string;
  part_id: string;
  stok_parts?: { ad: string; tur: string } | null;
}

export interface StokCihaz {
  id: string;
  seri_no: string;
  model_id: string;
  renk: string | null;
  durum: string;
  musteri_adi: string | null;
  fatura_no?: string | null;
  uretim_tarihi: string;
  olusturan: string | null;
  stok_models?: { kisa_ad: string; tam_ad: string | null } | null;
}

export interface StokIslemKalemi {
  id: string;
  islem_id: string;
  part_id: string;
  miktar: number;
  renk: string | null;
  stok_parts?: { ad: string; birim: string } | null;
}

export interface StokIslem {
  id: string;
  model_id: string | null;
  hedef: 'musteriye' | 'hazir_stok' | 'parca_satis';
  musteri_adi: string | null;
  not_metni: string | null;
  fatura_no?: string | null;
  fatura_tarihi?: string | null;
  seri_nolar?: string[] | null;
  seri_takip?: boolean;
  /** Parça satışında fişe yazılan teslim eden adı. */
  teslim_eden?: string | null;
  olusturan: string | null;
  created_at: string;
  stok_models?: { kisa_ad: string; tam_ad: string | null } | null;
  stok_islem_kalemleri?: StokIslemKalemi[];
}

export interface StokHareket {
  id: string;
  part_id: string | null;
  model_id: string | null;
  miktar: number;
  neden: string;
  islem_id: string | null;
  olusturan: string | null;
  created_at: string;
  /** Düzeltme hareketlerinde sebep (Kayıp, Hurda, Sayım farkı, Hatalı kayıt, Diğer). */
  sebep?: string | null;
  /** Düzeltme hareketlerinde serbest açıklama. */
  aciklama?: string | null;
  stok_parts?: { ad: string } | null;
  stok_models?: { kisa_ad: string } | null;
}

export interface ProductionResult {
  islem_id: string;
  seri_no: string | null;
  cihaz_id: string | null;
  kalem_sayisi: number;
  /** Müşteriye çıkışta sistem tarafından üretilen fiş numarası. */
  fatura_no?: string | null;
}

/** Çoklu cihaz üretiminin tek transaction sonucu. */
export interface BulkProductionResult {
  islem_id: string;
  adet: number;
  seri_no: string | null;
  seri_nolar: string[];
  cihaz_id: string | null;
  cihaz_idler: string[];
  kalem_sayisi: number;
  fatura_no?: string | null;
}

/** Hazır cihaz düzeltmesinin (kayıp/hurda/sayım) sonucu. */
export interface StockCorrectionResult {
  model_id: string | null;
  seri_no: string | null;
  cihaz_id: string | null;
  adet: number;
  sebep: string | null;
  aciklama: string | null;
}

/** Parça satışının tek transaction sonucu. */
export interface PartSaleResult {
  islem_id: string;
  kalem_sayisi: number;
  toplam_adet: number;
  /** Sistem tarafından üretilen fiş numarası. */
  fatura_no?: string | null;
}

/** Çoklu hazır cihaz çıkışının tek transaction sonucu. */
export interface BulkDeviceExitResult {
  islem_id: string;
  adet: number;
  seri_nolar: string[];
  seri_no?: string | null;
  cihaz_id: string | null;
  model_id: string | null;
  kalem_sayisi: number;
  fatura_no?: string | null;
  /** Çıkış sırasında üretilen yeni seriler; arayüzde "Yeni" olarak işaretlenir. */
  yeni_seri_nolar?: string[];
}

/**
 * Seri takipsiz üretilmiş hazır cihazlara çıkışta seri atanması.
 * Mevcut seriler + üretilecek yeni seriler tek RPC / tek transaction'da işlenir.
 */
export interface SerialAssignExitPayload {
  modelId: string;
  /** Kullanıcının seçtiği, hazır stoktaki mevcut seriler. */
  mevcutSeriNolar: string[];
  /** Üretilecek yeni seri sayısı (adet - mevcut seri sayısı). */
  yeniSeriAdedi: number;
  adet: number;
  musteriAdi: string;
  notMetni?: string | null;
  teslimEden?: string;
  olusturan?: string;
}

/**
 * Çıkış öncesi, fark kadar yeni seriyi hazır stoğa kaydetmek için kullanılır.
 * stok_next_serial ile numara alınır, stok_cihazlar'a hazir_stok kaydı yazılır.
 */
export interface SerialGeneratePayload {
  modelId: string;
  /** stok_next_serial parametresi (model.kisa_ad). */
  modelKodu: string;
  adet: number;
}

export interface BottleneckPart {
  part: StokPart;
  required: number;
  available: number;
  missing: number;
}

export interface ModelBottleneck {
  model: StokModel;
  shortages: BottleneckPart[];
}

export type StokTab =
  | 'panel'
  | 'parcalar'
  | 'modeller'
  | 'recete'
  | 'koli'
  | 'hazir'
  | 'cihazlar'
  | 'fisler';

export const PART_TYPES = [
  'kutu',
  'kablo',
  'devre',
  'ekran',
  'led',
  'rfid',
  'koli',
  'etiket',
  'aksesuar',
  'diger',
];

/**
 * Ekranda görünen standart tür adları.
 * DB değerleri (kutu/devre/diger) değiştirilmez; yalnızca görüntüleme katmanı
 * yeni endüstriyel adları kullanır. Alias'lar eski/elle yazılmış kayıtlar içindir.
 */
export const PART_TYPE_LABELS: Record<string, string> = {
  kutu: 'Kasa',
  kablo: 'Kablo',
  devre: 'PCB',
  ekran: 'Ekran',
  led: 'LED',
  rfid: 'RFID',
  koli: 'Koli',
  etiket: 'Etiket',
  aksesuar: 'Aksesuar (bağımsız satış)',
  diger: 'Diğer',
  // Geriye dönük / elle girilmiş olası değerler.
  kasa: 'Kasa',
  pcb: 'PCB',
  'diğer': 'Diğer',
};

/** DB'deki tür değerinden ekranda gösterilecek standart adı üretir. */
export function partTypeLabel(tur: unknown): string {
  const raw = String(tur ?? '').trim();
  if (!raw) return '—';
  const anahtar = raw.toLocaleLowerCase('tr-TR');
  return PART_TYPE_LABELS[anahtar] || PART_TYPE_LABELS[raw] || raw;
}

/** Bağımsız satılan aksesuarlar reçete/üretim/koli akışlarından hariç tutulur. */
export const isAksesuar = (part: { tur: string }): boolean => part.tur === 'aksesuar';

export const PART_UNITS = ['adet', 'metre', 'kutu', 'paket', 'set', 'kg', 'litre'];

export const MODEL_CATEGORIES = ['wallbox', 'portatif'];

export const DEVICE_COLORS = ['Siyah', 'Beyaz'];

export const DEVICE_STATUS_LABELS: Record<string, string> = {
  hazir_stok: 'Hazır Stok',
  musteride: 'Müşteride',
};
