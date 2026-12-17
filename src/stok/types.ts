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
  /** İsteğe bağlı malzeme / kart kodu; eski kayıtlarda yok veya null. */
  kod?: string | null;
  image_url?: string | null;
  created_at?: string;
}

export interface StokModel {
  id: string;
  kisa_ad: string;
  tam_ad: string | null;
  kategori: string;
  hazir_stok: number;
  hedef_stok: number;
  image_url?: string | null;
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
  stok_parts?: { ad: string; tur: string; kod?: string | null } | null;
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

/** Barkodla test raporunun sonucu. */
export type TestSonucu = 'GECTI' | 'KALDI';

/** Seri numarasına bağlı, cihaz sicilinde görüntülenen test raporu. */
export interface StokTestRaporu {
  id: string;
  seri_no: string;
  cihaz_id: string | null;
  /** Test anındaki model adı; cihaz silinse de rapor okunabilir. */
  model: string | null;
  test_standi: string;
  voltaj: number | null;
  sure_dk: number | null;
  sonuc: TestSonucu;
  aciklama: string | null;
  operator: string | null;
  test_tarihi: string;
  created_at?: string;
}

export interface StokTestRaporuInput {
  seri_no: string;
  cihaz_id?: string | null;
  model?: string | null;
  test_standi: string;
  voltaj?: number | null;
  sure_dk?: number | null;
  sonuc: TestSonucu;
  aciklama?: string | null;
  operator?: string | null;
}

export interface StokIslemKalemi {
  id: string;
  islem_id: string;
  part_id: string;
  miktar: number;
  renk: string | null;
  stok_parts?: { ad: string; birim: string; kod?: string | null } | null;
}

export interface StokIslem {
  id: string;
  model_id: string | null;
  hedef: 'musteriye' | 'hazir_stok' | 'parca_satis' | 'tedarikci_mal_kabul';
  musteri_adi: string | null;
  not_metni: string | null;
  fatura_no?: string | null;
  fatura_tarihi?: string | null;
  /** Tedarikçi mal kabulünde fatura/irsaliyeyi veren firma (serbest metin). */
  tedarikci?: string | null;
  /** stok-faturalar bucket'ındaki dosyanın herkese açık URL'si. */
  fatura_url?: string | null;
  /** Yüklenen orijinal fatura dosya adı. */
  fatura_dosya_adi?: string | null;
  seri_nolar?: string[] | null;
  seri_takip?: boolean;
  /** Parça çıkışında fişe yazılan teslim eden adı. */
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
  stok_parts?: { ad: string; kod?: string | null } | null;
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

/** Parça çıkışının tek transaction sonucu. */
export interface PartSaleResult {
  islem_id: string;
  kalem_sayisi: number;
  toplam_adet: number;
  /** Sistem tarafından üretilen fiş numarası. */
  fatura_no?: string | null;
}

/** Tedarikçi mal kabulünün (fatura + çoklu parça girişi) tek transaction sonucu. */
export interface TedarikciMalKabulResult {
  islem_id: string;
  hedef: 'tedarikci_mal_kabul';
  kalem_sayisi: number;
  toplam_adet: number;
  fatura_no?: string | null;
  tedarikci?: string | null;
  fatura_url?: string | null;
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

/** Kart Dizgi iş paketinin aşamaları. DB'de saklanan değerler değiştirilmez. */
export type DizgiDurumu =
  | 'gonderildi'
  | 'smd_teslim_alindi'
  | 'smd_diziliyor'
  | 'dip_devredildi'
  | 'dip_diziliyor'
  | 'ewatt_devredildi'
  | 'stok_onaylandi'
  /** SMD tamamlandı; adet DIP ara stoğa alındı. Aynı kayıt DIP ile devam eder. */
  | 'smd_ara_stokta';

/** durum_gecmisi dizisindeki tek adım. */
export interface DizgiGecmisAdimi {
  zaman: string;
  asama: string;
  not?: string | null;
  yapan?: string | null;
  /** v35: SMD tamamlama sırasında girilen sağlam/fire adetleri (varsa). */
  saglam_adet?: number | null;
  fire_adet?: number | null;
}

/**
 * Tek bir DIP aktarımının bağımsız durumu (v33).
 * Ana iş paketinin `adet` değerinden ayrıdır; her aktarım kendi DIP/KK
 * sürecini taşır ve aynı takip numarası altında izlenir.
 */
export type DizgiAktarimDurumu =
  | 'dip_devredildi'
  | 'dip_diziliyor'
  | 'ewatt_devredildi'
  | 'kk_tamamlandi';

/** `dip_aktarimlari` jsonb dizisindeki tek aktarım kaydı. */
export interface DizgiDipAktarimi {
  /** Paket içindeki sıra numarası (1'den başlar). */
  no: number;
  /** Bu aktarımın adedi; ana parti adedini değiştirmez. */
  adet: number;
  /** Aktarımın kaynağı: smd_ara_stok, ara_stok_cek veya legacy. */
  kaynak?: string | null;
  durum: DizgiAktarimDurumu | string;
  zaman?: string | null;
  yapan?: string | null;
  not?: string | null;
  kk_kabul_adet?: number | null;
  kk_red_adet?: number | null;
  kk_notu?: string | null;
  kk_zaman?: string | null;
  kk_yapan?: string | null;
}

/** İç yönetim ekranındaki dizgi iş paketi (public_token yönetim için de görünür). */
export interface StokDizgi {
  id: string;
  takip_kodu: string;
  public_token: string;
  part_id: string;
  adet: number;
  firma_sorumlu: string;
  durum: DizgiDurumu;
  /** Talep oluşturulurken mevcut DIP ara stoktan karşılanan adet. */
  ara_stok_karsilanan_adet?: number | null;
  /** v33: DIP dizgiye aktarılan toplam adet (ana `adet` değişmez). */
  dip_aktarilan_adet?: number | null;
  /** v33: Her DIP aktarımının bağımsız kayıtları. */
  dip_aktarimlari?: DizgiDipAktarimi[] | null;
  saglam_adet: number | null;
  hatali_adet: number;
  firma_notu: string | null;
  qc_notu: string | null;
  qc_yapan: string | null;
  /** v23 KK kabul/red alanları; eski kayıtlarda boş olabilir. */
  kk_kabul_adet?: number | null;
  kk_red_adet?: number | null;
  kk_red_notu?: string | null;
  /** v35: SMD tamamlama sağlam/fire ayrımı (eski kayıtlarda null/0). */
  smd_saglam_adet?: number | null;
  smd_fire_adet?: number | null;
  durum_gecmisi: DizgiGecmisAdimi[] | null;
  created_at: string;
  updated_at?: string;
  completed_at?: string | null;
  stok_parts?: { ad: string; kod?: string | null } | null;
}

/** Dış public RPC'den dönen, erişim anahtarını içermeyen kayıt. */
export interface DizgiPublicKayit {
  id: string;
  takip_kodu: string;
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  adet: number;
  firma_sorumlu: string;
  durum: DizgiDurumu;
  /** Talep oluşturulurken ara stoktan karşılanan adet. */
  ara_stok_karsilanan_adet?: number | null;
  /** v33: DIP dizgiye aktarılan toplam adet. */
  dip_aktarilan_adet?: number | null;
  /** v33: DIP dizgiye aktarılmayı bekleyen kalan adet. */
  dip_kalan_adet?: number | null;
  /** v33: Her DIP aktarımının bağımsız kayıtları. */
  dip_aktarimlari?: DizgiDipAktarimi[] | null;
  saglam_adet: number | null;
  hatali_adet: number;
  firma_notu: string | null;
  qc_notu: string | null;
  qc_yapan: string | null;
  kk_kabul_adet?: number | null;
  kk_red_adet?: number | null;
  kk_red_notu?: string | null;
  durum_gecmisi: DizgiGecmisAdimi[];
  created_at: string;
  updated_at?: string;
  completed_at?: string | null;
}

/** DIP Ara Stok bakiyesi (ürün / kart kodu bazında SMD hazır adedi). */
export interface DizgiAraStokBakiyesi {
  id: string;
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  adet: number;
  son_takip_kodu?: string | null;
  updated_at?: string;
}

/** Dizgi Atölyesi ekranının salt-okunur canlı besleme satırı. */
export interface DizgiPortalKayit {
  id: string;
  kayit_turu: 'paket' | 'ara_stok';
  dizgi_id?: string | null;
  public_token?: string | null;
  takip_kodu?: string | null;
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  adet: number;
  /** KK sonrası gerçekten stoğa giren adet (besleme v23 ile taşınır). */
  saglam_adet?: number | null;
  /** v33: DIP dizgiye aktarılan toplam adet. */
  dip_aktarilan_adet?: number | null;
  /** v33: Her DIP aktarımının bağımsız kayıtları. */
  dip_aktarimlari?: DizgiDipAktarimi[] | null;
  kk_kabul_adet?: number | null;
  kk_red_adet?: number | null;
  kk_red_notu?: string | null;
  /** v35: SMD tamamlama sağlam/fire ayrımı. */
  smd_saglam_adet?: number | null;
  smd_fire_adet?: number | null;
  durum?: string | null;
  firma_sorumlu?: string | null;
  created_at?: string | null;
  updated_at?: string;
}

/** DIP ara stoktan kısmi adet çekilerek açılan yeni DIP iş paketi. */
export interface DizgiAraStokCekSonucu {
  id: string;
  takip_kodu: string;
  public_token: string;
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  adet: number;
  kalan_bakiye: number;
  durum: DizgiDurumu;
  /** v33: Hedef paket verildiyse aynı takip numarası; yeni pakette de dolu. */
  dizgi_id?: string;
  /** v33: Eklenen DIP aktarımının sıra numarası. */
  aktarim_no?: number | null;
  /** v33: Hedef pakette aktarım sonrası kalan adet. */
  kalan_adet?: number | null;
}

/** DIP ara stoğa manuel adet ekleme sonucu. */
export interface DizgiAraStokEkleSonucu {
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  eklenen_adet: number;
  yeni_bakiye: number;
}

/** KK detay okuması için StokDizgi'nin erişim anahtarı içermeyen alt kümesi. */
export type DizgiKkDetay = Pick<
  StokDizgi,
  | 'id'
  | 'takip_kodu'
  | 'part_id'
  | 'adet'
  | 'durum'
  | 'saglam_adet'
  | 'hatali_adet'
  | 'qc_notu'
  | 'qc_yapan'
  | 'kk_kabul_adet'
  | 'kk_red_adet'
  | 'kk_red_notu'
  | 'dip_aktarilan_adet'
  | 'dip_aktarimlari'
  | 'durum_gecmisi'
  | 'created_at'
  | 'updated_at'
  | 'completed_at'
  | 'stok_parts'
>;

/** DIP ara stok hareket kaydı (salt okunur görünüm). */
export interface DizgiAraStokHareketi {
  id: string;
  part_id: string;
  miktar: number;
  neden: 'smd_tamamlandi' | 'dipye_gonderildi' | 'duzeltme' | string;
  takip_kodu?: string | null;
  olusturan?: string | null;
  created_at: string;
  stok_parts?: { ad: string; kod?: string | null } | null;
}

/** Kart Dizgi ekranındaki birleşik hareket satırı. */
export interface DizgiHareketKaydi {
  id: string;
  zaman: string;
  takip_kodu?: string | null;
  part_ad: string;
  part_kod?: string | null;
  asama: string;
  not?: string | null;
  yapan?: string | null;
  adet?: number | null;
  kaynak: 'paket' | 'ara_stok' | 'kk' | 'aktarim';
}

/** Kart/model bazlı üretim raporu satırı. */
export interface DizgiRaporSatiri {
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  talep: number;
  smd: number;
  dip: number;
  araStok: number;
  kkBekleyen: number;
  kabul: number;
  red: number;
  hazirStok: number;
  tamamlanan: number;
}

export type StokTab =
  | 'panel'
  | 'parcalar'
  | 'kart_dizgi'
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
  'donusturucu_7_4kw',
  'donusturucu_22kw',
  'type2_soket_22kw',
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
  donusturucu_7_4kw: '7.4kW Dönüştürücü',
  donusturucu_22kw: '22kW Dönüştürücü',
  type2_soket_22kw: 'Type 2 Soket (22kW)',
  aksesuar: 'Aksesuar (bağımsız satış)',
  diger: 'Diğer',
  // Geriye dönük / elle girilmiş olası değerler.
  kasa: 'Kasa',
  pcb: 'PCB',
  'diğer': 'Diğer',
  '7.4kw dönüştürücü': '7.4kW Dönüştürücü',
  '22kw dönüştürücü': '22kW Dönüştürücü',
  '7.4kw donusturucu': '7.4kW Dönüştürücü',
  '22kw donusturucu': '22kW Dönüştürücü',
  'type 2 soket (22kw)': 'Type 2 Soket (22kW)',
  'type2 soket 22kw': 'Type 2 Soket (22kW)',
};

/** DB'deki tür değerinden ekranda gösterilecek standart adı üretir. */
export function partTypeLabel(tur: unknown): string {
  const raw = String(tur ?? '').trim();
  if (!raw) return '-';
  const anahtar = raw.toLocaleLowerCase('tr-TR');
  return PART_TYPE_LABELS[anahtar] || PART_TYPE_LABELS[raw] || raw;
}

/** Parça türüne göre rozet tonu (liste/özet ekranlarında tutarlı görünüm). */
export function partTypeTone(
  tur: unknown
): 'green' | 'red' | 'amber' | 'blue' | 'gray' {
  const raw = String(tur ?? '').trim().toLocaleLowerCase('tr-TR');
  if (raw === 'donusturucu_7_4kw' || raw === 'donusturucu_22kw' || raw.includes('dönüştürücü') || raw.includes('donusturucu')) return 'green';
  if (raw === 'kablo') return 'blue';
  if (raw === 'kutu' || raw === 'kasa') return 'amber';
  if (raw === 'devre' || raw === 'pcb') return 'blue';
  if (raw === 'aksesuar') return 'gray';
  if (raw === 'diger' || raw === 'diğer') return 'gray';
  return 'blue';
}

export const isAksesuar = (part: { tur: string }): boolean => part.tur === 'aksesuar';

export const PART_UNITS = ['adet', 'metre', 'kutu', 'paket', 'set', 'kg', 'litre'];

export const MODEL_CATEGORIES = ['wallbox', 'portatif'];

export const DEVICE_COLORS = ['Siyah', 'Beyaz'];

export const DEVICE_STATUS_LABELS: Record<string, string> = {
  hazir_stok: 'Hazır Stok',
  musteride: 'Müşteride',
};
