// Stok & üretim modülü veri katmanı.
// Tüm stok değişiklikleri Supabase RPC fonksiyonları üzerinden yapılır:
//   stok_uretim_kaydet_v2      -> hazır stok üretimi / seri takipsiz müşteri çıkışı
//   stok_musteri_cihaz_cikis   -> seri takipli müşteriye cihaz çıkışı
//   stok_hazir_cihaz_cikis     -> hazır cihaz stoğundan müşteriye çıkış (parça düşümü yok)
//   stok_hareket_ekle          -> stok girişi / sayım düzeltmesi
// stok_parts.stok alanına uygulamadan doğrudan yazılmaz.
import { supabase } from '../supabaseClient';
import { getCurrentUser } from '../authService';
import { 
  assertDizgiExecutionAccess, 
  assertStokAdmin, 
  assertSmdExecutionAccess, 
  assertDipExecutionAccess 
} from './permissions';
import {
  BottleneckPart,
  BulkDeviceExitResult,
  BulkProductionResult,
  DizgiAraStokBakiyesi,
  DizgiAraStokCekSonucu,
  DizgiAraStokEkleSonucu,
  DizgiAraStokHareketi,
  DizgiDurumu,
  DizgiKkDetay,
  DizgiPortalKayit,
  DizgiPublicKayit,
  isAksesuar,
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
  StokTestRaporu,
  StokTestRaporuInput,
  StockCorrectionResult,
  TedarikciMalKabulResult,
  SerialAssignExitPayload,
  SerialGeneratePayload,
  StokDizgi,
} from './types';
import {
  EWATT_SERIAL_PATTERN,
  normalizeEwattSerial,
  serialLookupCandidates,
} from './serial';
import { BEKLEYEN_MUSTERI_ADI, isBekleyenMusteriAdi } from './musteriAdiBekleniyor';
import { normalizeParcaKodu } from './parcaKodu';
import { kabloAdiOlustur, parseKabloTipi } from './kablo';
import { DIZGI_FASON_VARSAYILAN, dizgiFirmaAdi } from './dizgi';
import { parseGeneratedFisNo } from './fisNo';
import type { FisImzaBelgeTuru, FisImzaVerisi } from './fisImza';

export { isEwattFisNo, isLegacyFisNo, normalizeFisNo } from './fisNo';

/** RPC sonucundaki yeni fiş numarasını doğrular; boşsa null döner. */
function fisNoFromResult(value: unknown): string | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  return parseGeneratedFisNo(value);
}

export interface BomRow extends StokBomItem {
  stok_parts?: StokPart | null;
}

export interface PartInput {
  ad: string;
  tur: string;
  birim: string;
  kritik_esik: number;
  renge_bagli: boolean;
  /** İsteğe bağlı malzeme / kayıt kodu; boşsa null olarak yazılır. */
  kod?: string | null;
  image_url?: string | null;
  /**
   * Yalnızca türü "kablo" olan parçalar için geçerli uzunluk alanı.
   * DB kolonu değildir; kayıt sırasında adın sonuna "X metre" olarak yazılır.
   */
  kablo_metre?: string | number | null;
}

export interface ModelInput {
  kisa_ad: string;
  tam_ad: string;
  kategori: string;
  hedef_stok: number;
  image_url?: string | null;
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
  /** Çıkışı yapan oturum kullanıcısı; verilmezse oturumdan alınır. */
  olusturan?: string;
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
  /** Çıkışı teslim alan/eden kişi; fişte gösterilir. */
  teslimEden?: string;
  /** Çıkışı düzenleyen (oturum kullanıcısı); fişte gösterilir. */
  olusturan?: string;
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
  /** Çıkışı yapan oturum kullanıcısı; verilmezse oturumdan alınır. */
  olusturan?: string;
  /** Renk bilgisi kullanılmaz; her satır parça + miktar. */
  kalemler: { part_id: string; miktar: number }[];
}

export interface TedarikciMalKabulPayload {
  tedarikci: string;
  faturaNo: string;
  /** YYYY-AA-GG (RPC 'date' parametresi). */
  faturaTarihi: string;
  notMetni?: string;
  /** stok-faturalar bucket'ına yüklendiyse herkese açık dosya URL'si. */
  faturaUrl?: string | null;
  faturaDosyaAdi?: string | null;
  kalemler: { part_id: string; miktar: number }[];
  olusturan?: string;
}

export interface FaturaDosyasiYuklemeSonucu {
  url: string;
  path: string;
  dosyaAdi: string;
}

function fail(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

/**
 * STOK & ÜRETİM yazma işlemleri için tek yetki kapısı.
 * Aktif oturum yoksa veya stok admin güvencesi yoksa standart mesajla engellenir.
 */
function requireStokAdmin(): void {
  assertStokAdmin(getCurrentUser());
}

/**
 * ?dizgi=TOKEN gibi oturumsuz bağlantılar, stok admini ve onaylı Dizgi
 * Atölyesi hesabı (eski genel atölye) SMD/DIP adımlarını ilerletebilir.
 * Yeni SMD/DIP rolleri kendi aşamalarını ilerletir.
 * QC ve ara stok çekme `requireStokAdmin()` ile admin'de kalır.
 */
function requireDizgiStepAccess(): void {
  const user = getCurrentUser();
  if (user) assertDizgiExecutionAccess(user);
}

/**
 * SMD Atölyesi yetkisi: stok admin, SMD step user veya eski Dizgi step user.
 * SMD aşamalarını (teslim alma, dizgi başlatma, tamamlama) ilerletmek için.
 */
function requireSmdStepAccess(): void {
  const user = getCurrentUser();
  if (user) assertSmdExecutionAccess(user);
}

/**
 * DIP Dizgi yetkisi: stok admin, DIP step user veya eski Dizgi step user.
 * DIP aşamalarını (teslim alma, dizgi başlatma, tamamlama/KK'ya gönderme) ilerletmek için.
 */
function requireDipStepAccess(): void {
  const user = getCurrentUser();
  if (user) assertDipExecutionAccess(user);
}

/** O an giriş yapmış kullanıcının görünen adı (ad soyad, yoksa e-posta). */
function currentActorName(): string | null {
  const user = getCurrentUser();
  return (user?.fullName || user?.email || '').trim() || null;
}

/**
 * Fiş (`stok_islemler`) ve stok hareketlerine (`stok_hareketler`) işlemi yapan
 * kullanıcı adını yazar. Bazı eski RPC sürümleri `olusturan` kolonunu doldurmadığı
 * için işlem sonrası garanti edilir; yalnızca boş alanlar güncellenir.
 * Stok işlemi zaten başarıyla tamamlandığından, bu alan yazılamazsa ana işlem
 * hata gibi gösterilmez.
 */
async function ensureIslemOlusturan(
  islemId: string | null | undefined,
  olusturan: string | null | undefined
): Promise<void> {
  const ad = String(olusturan ?? '').trim();
  if (!ad || !islemId) return;

  const sonuclar = await Promise.allSettled([
    supabase
      .from('stok_islemler')
      .update({ olusturan: ad })
      .eq('id', islemId)
      .is('olusturan', null),
    supabase
      .from('stok_hareketler')
      .update({ olusturan: ad })
      .eq('islem_id', islemId)
      .is('olusturan', null),
  ]);

  for (const sonuc of sonuclar) {
    if (sonuc.status === 'rejected') {
      console.warn('İşlemi yapan kullanıcı bilgisi kaydedilemedi:', sonuc.reason);
    } else if (sonuc.value?.error) {
      console.warn('İşlemi yapan kullanıcı bilgisi kaydedilemedi:', sonuc.value.error.message);
    }
  }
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

/** Kabloda uzunluk girildiyse adı "X metre" ekiyle normalize eder; diğer türlerde ad değişmez. */
/** Kabloda uzunluk girildiyse ad?n "X metre" ekiyle normalize eder; di?er t?rlerde ad de?i?mez.
 *  Tip (giri?/??k??) UI taraf?nda ada yaz?lm?? gelir; yeniden olu?tururken korunur,
 *  aksi halde API katman? tipi sessizce d???r?r (kay?t ba?ar?l? g?r?n?r ama rozet kaybolur). */
function parcaAdi(input: PartInput): string {
  const ad = input.ad.trim();
  if (input.tur !== 'kablo') return ad;
  return kabloAdiOlustur(ad, input.kablo_metre, parseKabloTipi(ad));
}

export async function createPart(input: PartInput): Promise<StokPart> {
  requireStokAdmin();
  // kablo_metre yalnızca form alanıdır; DB'ye kolon olarak gönderilmez.
  const { kablo_metre: _kabloMetre, ...payload } = input;
  const { data, error } = await supabase
    .from('stok_parts')
    // Yeni parça her zaman 0 stokla açılır; stok girişi hareket olarak eklenir.
    // Kod standardı tek noktada uygulanır: trim + büyük harf, boşsa null.
    .insert({
      ...payload,
      ad: parcaAdi(input),
      kod: normalizeParcaKodu(input.kod),
      // Fotoğraf alanı her kayıtta açıkça yazılır; null gönderilirse temizlenir.
      image_url: input.image_url ?? null,
      stok: 0,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Bu parça adı, parça türü ve tedarikçi kodu kombinasyonu zaten kayıtlı.');
    fail(error, 'Parça eklenemedi.');
  }
  return data as StokPart;
}

export async function updatePart(id: string, input: PartInput): Promise<StokPart> {
  requireStokAdmin();
  // kablo_metre yalnızca form alanıdır; DB'ye kolon olarak gönderilmez.
  const { kablo_metre: _kabloMetre, ...payload } = input;
  const { data, error } = await supabase
    .from('stok_parts')
    .update({
      ...payload,
      ad: parcaAdi(input),
      kod: normalizeParcaKodu(input.kod),
      // Fotoğraf alanı her güncellemede açıkça yazılır; null gönderilirse temizlenir.
      image_url: input.image_url ?? null,
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Bu parça adı, parça türü ve tedarikçi kodu kombinasyonu zaten kayıtlı.');
    fail(error, 'Parça güncellenemedi.');
  }
  return data as StokPart;
}

export async function setPartActive(id: string, aktif: boolean): Promise<void> {
  requireStokAdmin();
  const { error } = await supabase.from('stok_parts').update({ aktif }).eq('id', id);
  if (error) fail(error, 'Parça durumu güncellenemedi.');
}

/** Bir parçanın dört farklı kayıt grubunda kaç kez kullanıldığının kırılımı. */
export interface PartUsage {
  /** stok_bom — reçeteler */
  bom: number;
  /** stok_koli_tipleri — koli tipi bağlantısı */
  koliTipleri: number;
  /** stok_islem_kalemleri — geçmiş işlem kalemleri */
  islemKalemleri: number;
  /** stok_hareketler — stok giriş/çıkış hareketleri */
  hareketler: number;
  /** stok_kart_dizgi — kart dizgi / üretim takip kayıtları */
  kartDizgi: number;
  /** stok_dizgi_ara_stok — DIP ara stok bakiyesi */
  araStok: number;
  /** stok_dizgi_ara_stok_hareketler — DIP ara stok hareketleri */
  araStokHareketleri: number;
  toplam: number;
}

/**
 * Parçanın silinmesine engel teşkil eden tüm kullanımları sayar.
 * Veritabanında şema değişikliği yapılmaz; yalnızca salt okunur count sorguları.
 */
export async function partUsage(partId: string): Promise<PartUsage> {
  const [bom, koli, kalem, hareket, kartDizgi, araStok, araStokHareketleri] = await Promise.all([
    supabase.from('stok_bom').select('id', { count: 'exact', head: true }).eq('part_id', partId),
    supabase.from('stok_koli_tipleri').select('id', { count: 'exact', head: true }).eq('part_id', partId),
    supabase.from('stok_islem_kalemleri').select('id', { count: 'exact', head: true }).eq('part_id', partId),
    supabase.from('stok_hareketler').select('id', { count: 'exact', head: true }).eq('part_id', partId),
    supabase.from('stok_kart_dizgi').select('id', { count: 'exact', head: true }).eq('part_id', partId),
    supabase.from('stok_dizgi_ara_stok').select('part_id', { count: 'exact', head: true }).eq('part_id', partId),
    supabase
      .from('stok_dizgi_ara_stok_hareketler')
      .select('id', { count: 'exact', head: true })
      .eq('part_id', partId),
  ]);

  const hata =
    bom.error ||
    koli.error ||
    kalem.error ||
    hareket.error ||
    kartDizgi.error ||
    araStok.error ||
    araStokHareketleri.error;
  if (hata) fail(hata, 'Parçanın kullanımı kontrol edilemedi.');

  const kullanim: PartUsage = {
    bom: bom.count ?? 0,
    koliTipleri: koli.count ?? 0,
    islemKalemleri: kalem.count ?? 0,
    hareketler: hareket.count ?? 0,
    kartDizgi: kartDizgi.count ?? 0,
    araStok: araStok.count ?? 0,
    araStokHareketleri: araStokHareketleri.count ?? 0,
    toplam: 0,
  };
  kullanim.toplam =
    kullanim.bom +
    kullanim.koliTipleri +
    kullanim.islemKalemleri +
    kullanim.hareketler +
    kullanim.kartDizgi +
    kullanim.araStok +
    kullanim.araStokHareketleri;
  return kullanim;
}

async function throwDeletePartError(error: { code?: string; message?: string } | null): Promise<never> {
  if (error?.code === '23503') {
    throw new Error('Bu parça başka kayıtlarda kullanılıyor. Silinemez, pasife alınabilir.');
  }
  fail(error, 'Parça silinemedi.');
}

/**
 * Kullanılmayan parçayı doğrudan stok_parts tablosundan siler.
 * FK / RLS hataları burada yakalanıp anlamlı mesaja çevrilir.
 */
export async function deletePart(id: string): Promise<void> {
  requireStokAdmin();
  const { data, error } = await supabase
    .from('stok_parts')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) await throwDeletePartError(error);
  if (!data || data.length === 0) {
    throw new Error('Parça silinemedi; kayıt bulunamadı veya silme yetkisi yok.');
  }
}

/**
 * Yalnızca yöneticiler için: parçayı referans veren kayıtları temizleyip parçayı kalıcı siler.
 * Geçmiş hareket/reçete/ara stok izleri geri alınamaz şekilde kaldırılır.
 */
export async function forceDeletePart(id: string): Promise<void> {
  requireStokAdmin();

  const steps: { label: string; run: () => Promise<{ error: { code?: string; message?: string } | null }> }[] = [
    { label: 'Reçete kayıtları', run: async () => await supabase.from('stok_bom').delete().eq('part_id', id) },
    { label: 'Koli tipi bağlantıları', run: async () => await supabase.from('stok_koli_tipleri').delete().eq('part_id', id) },
    { label: 'İşlem kalemleri', run: async () => await supabase.from('stok_islem_kalemleri').delete().eq('part_id', id) },
    { label: 'Kart dizgi kayıtları', run: async () => await supabase.from('stok_kart_dizgi').delete().eq('part_id', id) },
    { label: 'DIP ara stok hareketleri', run: async () => await supabase.from('stok_dizgi_ara_stok_hareketler').delete().eq('part_id', id) },
    { label: 'DIP ara stok bakiyesi', run: async () => await supabase.from('stok_dizgi_ara_stok').delete().eq('part_id', id) },
    { label: 'Stok hareketleri', run: async () => await supabase.from('stok_hareketler').delete().eq('part_id', id) },
  ];

  for (const step of steps) {
    const { error } = await step.run();
    if (error) {
      throw new Error(`${step.label} temizlenemedi: ${error.message || 'Bilinmeyen hata'}`);
    }
  }

  const { data, error } = await supabase
    .from('stok_parts')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) {
    if (error.code === '23503') {
      throw new Error(
        'Parça hâlâ başka kayıtlarda kullanılıyor (beklenmeyen bağlı kayıt). Zorla silme tamamlanamadı; lütfen bağlantılı modülü kontrol edin.'
      );
    }
    fail(error, 'Parça kalıcı olarak silinemedi.');
  }
  if (!data || data.length === 0) {
    throw new Error('Parça silinemedi; kayıt bulunamadı veya silme yetkisi yok.');
  }
}

/** Stok girişi / sayım düzeltmesi. Negatif miktar düşüş anlamına gelir. */
export async function stockEntry(
  partId: string,
  miktar: number,
  neden: 'giris' | 'sayim',
  olusturan?: string
): Promise<number> {
  requireStokAdmin();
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

// ---------------------------------------------------------------- MAL KABUL

const FATURA_BUCKET = 'stok-faturalar';

/**
 * Fatura PDF/görselini stok-faturalar bucket'ına yükler ve herkese açık URL'yi döner.
 * Kamera kullanılmaz; dosya yalnızca standart file picker / drag-drop ile gelir.
 */
export async function uploadFaturaDosyasi(
  file: File
): Promise<FaturaDosyasiYuklemeSonucu> {
  requireStokAdmin();
  const dosyaAdi = (file.name || 'fatura').trim();
  const guvenliAd =
    dosyaAdi
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(-80) || 'fatura';
  const rastgele =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const path = `${new Date().toISOString().slice(0, 10)}/${Date.now()}-${rastgele}-${guvenliAd}`;

  const { error } = await supabase.storage.from(FATURA_BUCKET).upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  });

  if (error) {
    if (/bucket|row-level security|permission|not found/i.test(error.message || '')) {
      throw new Error(
        'Fatura yüklenemedi. supabase/migration_v39_tedarikci_mal_kabul_fatura.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.'
      );
    }
    fail(error, 'Fatura dosyası yüklenemedi.');
  }

  const { data: publicData } = supabase.storage.from(FATURA_BUCKET).getPublicUrl(path);
  if (!publicData?.publicUrl) throw new Error('Fatura dosyası URL\'si alınamadı.');

  return { url: publicData.publicUrl, path, dosyaAdi };
}

/**
 * Tedarikçi mal kabulü: fatura bilgisi + çoklu parça girişi tek transaction'da
 * stok_islemler, stok_islem_kalemleri, stok_hareketler ve stok_parts üzerine yazılır.
 */
export async function tedarikciMalKabul(
  payload: TedarikciMalKabulPayload
): Promise<TedarikciMalKabulResult> {
  requireStokAdmin();

  const kalemler = payload.kalemler
    .map((kalem) => ({
      part_id: String(kalem.part_id || '').trim(),
      miktar: Math.trunc(Number(kalem.miktar) || 0),
    }))
    .filter((kalem) => !!kalem.part_id && kalem.miktar > 0);

  if (kalemler.length === 0) {
    throw new Error('En az bir malzeme satırı ve pozitif miktar gerekir.');
  }

  const { data, error } = await supabase.rpc('stok_tedarikci_mal_kabul', {
    p_tedarikci: payload.tedarikci.trim(),
    p_fatura_no: payload.faturaNo.trim(),
    p_fatura_tarihi: payload.faturaTarihi || null,
    p_not: payload.notMetni?.trim() || null,
    p_fatura_url: payload.faturaUrl?.trim() || null,
    p_fatura_dosya_adi: payload.faturaDosyaAdi?.trim() || null,
    p_kalemler: kalemler,
    p_olusturan: payload.olusturan?.trim() || null,
  });

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Mal kabul fonksiyonu bulunamadı. supabase/migration_v39_tedarikci_mal_kabul_fatura.sql dosyasını Supabase SQL Editor üzerinde çalıştırın.'
      );
    }
    fail(error, 'Mal kabul kaydedilemedi.');
  }

  return (data || {}) as TedarikciMalKabulResult;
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
  requireStokAdmin();
  const kisaAd = normalizeKisaAd(input.kisa_ad);
  if (!kisaAd) throw new Error('Kısa ad geçersiz.');
  const { data, error } = await supabase
    .from('stok_models')
    .insert({
      kisa_ad: kisaAd,
      tam_ad: input.tam_ad.trim() || null,
      kategori: input.kategori,
      hedef_stok: input.hedef_stok,
      image_url: input.image_url ?? null,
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
  requireStokAdmin();
  const kisaAd = normalizeKisaAd(input.kisa_ad);
  if (!kisaAd) throw new Error('Kısa ad geçersiz.');
  const { data, error } = await supabase
    .from('stok_models')
    .update({
      kisa_ad: kisaAd,
      tam_ad: input.tam_ad.trim() || null,
      kategori: input.kategori,
      hedef_stok: input.hedef_stok,
      image_url: input.image_url ?? null,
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
  requireStokAdmin();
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
  items: {
    part_id: string; miktar: number }[]
): Promise<void> {
  requireStokAdmin();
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
    .select('*, stok_parts(ad, tur, kod)')
    .order('ad', { ascending: true });
  if (error) fail(error, 'Koli tipleri yüklenemedi.');
  return (data || []) as StokKoliTipi[];
}

export async function createBoxType(ad: string, partId: string): Promise<void> {
  requireStokAdmin();
  const { error } = await supabase
    .from('stok_koli_tipleri')
    .insert({ ad: ad.trim(), part_id: partId });
  if (error) {
    if (error.code === '23505') throw new Error('Bu koli tipi adı zaten kayıtlı.');
    fail(error, 'Koli tipi eklenemedi.');
  }
}

export async function updateBoxType(id: string, ad: string, partId: string): Promise<void> {
  requireStokAdmin();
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
  requireStokAdmin();
  const { error } = await supabase.from('stok_koli_tipleri').delete().eq('id', id);
  if (error) fail(error, 'Koli tipi silinemedi.');
}

// ---------------------------------------------------------------- ÜRETİM / ÇIKIŞ

export async function produce(payload: ProductionPayload): Promise<ProductionResult> {
  requireStokAdmin();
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
  const result = (data || {}) as Partial<ProductionResult>;
  return {
    ...result,
    fatura_no: fisNoFromResult(result.fatura_no),
  } as ProductionResult;
}

/**
 * Çoklu cihaz üretimi: tek RPC / tek transaction.
 * Parça düşümü toplam miktar üzerinden yapılır; her cihaz için seri üretilir.
 */
export async function bulkProduce(payload: BulkProductionPayload): Promise<BulkProductionResult> {
  requireStokAdmin();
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
    fatura_no: fisNoFromResult(result.fatura_no),
  };
}

/**
 * Seri takipli müşteriye cihaz çıkışı.
 * Cihazı 'musteride' durumuna alır, hazır stoğu bir azaltır ve satış hareketi yazar.
 */
export async function customerDeviceOutput(
  payload: CustomerDevicePayload
): Promise<ProductionResult> {
  requireStokAdmin();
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
  const result = (data || {}) as Partial<ProductionResult>;
  return {
    ...result,
    fatura_no: fisNoFromResult(result.fatura_no),
  } as ProductionResult;
}

/**
 * Hazır cihaz stoğundan müşteriye çıkış.
 * Parça düşümü yapmaz; yalnızca hazır cihazı/stok adedini azaltır.
 * Seri verilmişse model seri kaydından alınır.
 */
export async function readyDeviceOutput(
  payload: ReadyDeviceOutputPayload
): Promise<ProductionResult> {
  requireStokAdmin();
  const olusturan = payload.olusturan?.trim() || currentActorName();
  const temelArgumanlar = {
    p_model_id: payload.seriNo?.trim() ? null : payload.modelId || null,
    p_seri_no: payload.seriNo?.trim() || null,
    p_musteri_adi: payload.musteriAdi.trim(),
    p_not: payload.notMetni?.trim() || null,
  };
  let { data, error } = await supabase.rpc('stok_hazir_cihaz_cikis', {
    ...temelArgumanlar,
    ...(olusturan ? { p_olusturan: olusturan } : {}),
  });
  // Eski 4 parametreli şemada p_olusturan yoksa çıkışı bozmadan tekrar dene.
  if (
    error &&
    olusturan &&
    /could not find the function|function .* does not exist|unexpected named parameter|unknown parameter/i.test(
      error.message || ''
    )
  ) {
    const retry = await supabase.rpc('stok_hazir_cihaz_cikis', temelArgumanlar);
    data = retry.data;
    error = retry.error;
  }
  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Hazır cihaz çıkış fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v5_hazir_cikis.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Hazır cihaz çıkışı kaydedilemedi.');
  }
  const result = (data || {}) as Partial<ProductionResult>;
  await ensureIslemOlusturan(result.islem_id, olusturan);
  return {
    ...result,
    fatura_no: fisNoFromResult(result.fatura_no),
  } as ProductionResult;
}

/**
 * Hazır cihaz stoğundan adetli (çoklu) müşteri çıkışı.
 * Tek RPC / tek transaction; tek fiş üretir, parça stoğuna dokunmaz.
 * Seri listesi doluysa model seri kayıtlarından alınır.
 */
export async function readyDeviceBulkOutput(
  payload: BulkDeviceExitPayload
): Promise<BulkDeviceExitResult> {
  requireStokAdmin();
  const adet = Math.max(1, Math.floor(payload.adet || 1));
  const seriNolar =
    payload.seriNolar && payload.seriNolar.length > 0
      ? payload.seriNolar.map((seri) => seri.trim()).filter(Boolean)
      : null;
  const olusturan = payload.olusturan?.trim() || currentActorName();

  const { data, error } = await supabase.rpc('stok_hazir_cihaz_toplu_cikis', {
    p_model_id: seriNolar ? null : payload.modelId || null,
    p_seri_nolar: seriNolar,
    p_adet: adet,
    p_musteri_adi: payload.musteriAdi.trim(),
    p_not: payload.notMetni?.trim() || null,
    p_teslim_eden: payload.teslimEden?.trim() || null,
    p_olusturan: olusturan,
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
  await ensureIslemOlusturan(result.islem_id, olusturan);
  return {
    islem_id: result.islem_id || '',
    adet: result.adet ?? adet,
    seri_nolar: Array.isArray(result.seri_nolar) ? result.seri_nolar : [],
    seri_no: result.seri_no ?? null,
    cihaz_id: result.cihaz_id ?? null,
    model_id: result.model_id ?? null,
    kalem_sayisi: result.kalem_sayisi ?? 0,
    fatura_no: fisNoFromResult(result.fatura_no),
  };
}

/**
 * Seri takipsiz hazır cihazlara çıkışta seri ata ve tek transaction'da çıkış yap.
 * RPC; stok_next_serial ile yeni seriler üretir, stok_cihazlar kayıtlarını oluşturur
 * ve mevcut stok_hazir_cihaz_toplu_cikis fonksiyonunu çağırır.
 */
export async function serialAssignAndExit(
  payload: SerialAssignExitPayload
): Promise<BulkDeviceExitResult> {
  requireStokAdmin();
  const adet = Math.max(1, Math.floor(payload.adet || 1));
  const yeniSeriAdedi = Math.max(0, Math.floor(payload.yeniSeriAdedi || 0));
  const mevcutSeriNolar = (payload.mevcutSeriNolar || [])
    .map((seri) => seri.trim())
    .filter(Boolean);
  const olusturan = payload.olusturan?.trim() || currentActorName();

  const { data, error } = await supabase.rpc('stok_seri_ata_ve_cikis', {
    p_model_id: payload.modelId,
    p_mevcut_seri_nolar: mevcutSeriNolar,
    p_yeni_seri_adedi: yeniSeriAdedi,
    p_adet: adet,
    p_musteri_adi: payload.musteriAdi.trim(),
    p_not: payload.notMetni?.trim() || null,
    p_teslim_eden: payload.teslimEden?.trim() || null,
    p_olusturan: olusturan,
  });

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Seri atama fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v11_seri_ata.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Seri atama ve çıkış kaydedilemedi.');
  }

  const result = (data || {}) as Partial<BulkDeviceExitResult>;
  await ensureIslemOlusturan(result.islem_id, olusturan);
  return {
    islem_id: result.islem_id || '',
    adet: result.adet ?? adet,
    seri_nolar: Array.isArray(result.seri_nolar) ? result.seri_nolar : [],
    seri_no: result.seri_no ?? null,
    cihaz_id: result.cihaz_id ?? null,
    model_id: result.model_id ?? payload.modelId,
    kalem_sayisi: result.kalem_sayisi ?? 0,
    fatura_no: fisNoFromResult(result.fatura_no),
    yeni_seri_nolar: Array.isArray(result.yeni_seri_nolar) ? result.yeni_seri_nolar : [],
  };
}

/**
 * Çıkış öncesi hazır stok için yeni seri kayıtları üretir.
 * Mevcut stok_next_serial fonksiyonundan numara alır; stok_cihazlar'a
 * 'hazir_stok' kaydı olarak yazar. SQL dosyası / tablo değişikliği yoktur.
 */
export async function generateReadyDeviceSerials(
  payload: SerialGeneratePayload
): Promise<StokCihaz[]> {
  requireStokAdmin();
  const adet = Math.max(1, Math.floor(payload.adet || 1));
  const seriNolar: string[] = [];

  for (let i = 0; i < adet; i++) {
    const { data, error } = await supabase.rpc('stok_next_serial', {
      p_model_kodu: payload.modelKodu,
    });
    if (error) {
      if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
        throw new Error(
          'Seri numarası üretecek fonksiyon bulunamadı. supabase/stok_schema.sql dosyasını kontrol edin.'
        );
      }
      fail(error, 'Seri numarası üretilemedi.');
    }
    if (typeof data !== 'string' || !data.trim()) {
      throw new Error('Seri numarası üretilemedi (boş sonuç).');
    }
    const seri = normalizeEwattSerial(data);
    if (!EWATT_SERIAL_PATTERN.test(seri)) {
      throw new Error(
        'Seri numarası EWA-000123 standardında değil. Supabase SQL Editor üzerinde supabase/stok_schema_v13_seri_standard.sql dosyasını çalıştırın.'
      );
    }
    seriNolar.push(seri);
  }

  const olusturan = currentActorName();
  const rows = seriNolar.map((seri_no) => ({
    seri_no,
    model_id: payload.modelId,
    renk: null,
    durum: 'hazir_stok',
    musteri_adi: null,
    olusturan,
  }));

  const { data: created, error: insertError } = await supabase
    .from('stok_cihazlar')
    .insert(rows)
    .select('id,seri_no,model_id,renk,durum,musteri_adi,fatura_no,uretim_tarihi,olusturan');
  if (insertError) fail(insertError, 'Yeni seri kayıtları hazır stoğa yazılamadı.');

  return (created || []) as StokCihaz[];
}

/**
 * Hazır cihaz düzeltmesi (kayıp / hurda / sayım farkı).
 * Müşteriye çıkış değildir: fiş oluşturmaz, stok_parts'a dokunmaz.
 * Tek RPC / tek transaction; seri verilmişse cihaz 'duzeltildi' olur.
 */
export async function correctReadyDevice(
  payload: StockCorrectionPayload
): Promise<StockCorrectionResult> {
  requireStokAdmin();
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
 * Parça çıkışı: seçilen parçaları tek transaction'da stoktan düşer ve tek fiş üretir.
 * Cihaz sayacına (hazir_stok) ve stok_cihazlar kayıtlarına dokunmaz.
 */
export async function sellParts(payload: PartSalePayload): Promise<PartSaleResult> {
  requireStokAdmin();
  const kalemler = payload.kalemler
    .map((item) => ({ part_id: item.part_id, miktar: Math.floor(item.miktar || 0) }))
    .filter((item) => item.part_id && item.miktar >= 1);
  const olusturan = payload.olusturan?.trim() || currentActorName();

  const temelArgumanlar = {
    p_musteri_adi: payload.musteriAdi.trim(),
    p_teslim_eden: payload.teslimEden.trim(),
    p_not: payload.notMetni?.trim() || null,
    p_kalemler: kalemler,
  };
  let { data, error } = await supabase.rpc('stok_parca_satis_kaydet', {
    ...temelArgumanlar,
    ...(olusturan ? { p_olusturan: olusturan } : {}),
  });
  // Eski 4 parametreli şemada p_olusturan yoksa çıkışı bozmadan tekrar dene.
  if (
    error &&
    olusturan &&
    /could not find the function|function .* does not exist|unexpected named parameter|unknown parameter/i.test(
      error.message || ''
    )
  ) {
    const retry = await supabase.rpc('stok_parca_satis_kaydet', temelArgumanlar);
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    if (/could not find the function|function .* does not exist/i.test(error.message || '')) {
      throw new Error(
        'Parça çıkışı fonksiyonu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v10_parca_satis.sql dosyasını çalıştırın.'
      );
    }
    fail(error, 'Parça çıkışı kaydedilemedi.');
  }

  const result = (data || {}) as Partial<PartSaleResult>;
  await ensureIslemOlusturan(result.islem_id, olusturan);
  return {
    islem_id: result.islem_id || '',
    kalem_sayisi: result.kalem_sayisi ?? kalemler.length,
    toplam_adet: result.toplam_adet ?? kalemler.reduce((sum, item) => sum + item.miktar, 0),
    fatura_no: fisNoFromResult(result.fatura_no),
  };
}

/**
 * "Müşteri Adı Bekleniyor" ile oluşturulan çıkışın gerçek müşteri adını girer.
 * Fiş (`stok_islemler`) ve seri takipli çıkışta ilgili cihaz kayıtları
 * (`stok_cihazlar`) güncellenir. `stok_hareketler` müşteri adını kendi kolonunda
 * tutmaz; `islem_id` üzerinden `stok_islemler` kaydını okuduğu için fiş
 * güncellendiğinde işlem geçmişindeki stok hareketleri de yeni adı gösterir.
 * Sonradan yazdırılan fişte de aynı güncel ad çıkar.
 */
export async function updateBekleyenMusteriAdi(payload: {
  islemId?: string | null;
  faturaNo?: string | null;
  yeniMusteriAdi: string;
}): Promise<void> {
  requireStokAdmin();
  const yeniAd = String(payload.yeniMusteriAdi ?? '').trim();
  if (!yeniAd) throw new Error('Müşteri adı boş olamaz.');
  if (isBekleyenMusteriAdi(yeniAd)) throw new Error('Lütfen gerçek müşteri adını girin.');

  const islemId = String(payload.islemId ?? '').trim() || null;
  const faturaNo = String(payload.faturaNo ?? '').trim() || null;
  if (!islemId && !faturaNo) throw new Error('Güncellenecek fiş kaydı bulunamadı.');

  let hedefFaturaNo = faturaNo;
  let seriNolar: string[] = [];

  if (islemId) {
    const { data: islem, error: selectError } = await supabase
      .from('stok_islemler')
      .select('id, fatura_no, musteri_adi, seri_nolar')
      .eq('id', islemId)
      .maybeSingle();
    if (selectError) fail(selectError, 'Fiş kaydı okunamadı.');
    if (!islem) throw new Error('Fiş kaydı bulunamadı.');

    hedefFaturaNo = String(islem.fatura_no ?? '').trim() || hedefFaturaNo;
    seriNolar = Array.isArray(islem.seri_nolar)
      ? (islem.seri_nolar as unknown[]).filter((x): x is string => typeof x === 'string' && !!x.trim())
      : [];

    const { data: updated, error } = await supabase
      .from('stok_islemler')
      .update({ musteri_adi: yeniAd })
      .eq('id', islemId)
      .eq('musteri_adi', BEKLEYEN_MUSTERI_ADI)
      .select('id')
      .maybeSingle();
    if (error) fail(error, 'Fişteki müşteri adı güncellenemedi.');
    if (!updated) {
      if (!isBekleyenMusteriAdi(islem.musteri_adi)) {
        throw new Error(`Bu fişin müşteri adı zaten girilmiş: ${islem.musteri_adi}`);
      }
      throw new Error('Fişteki müşteri adı güncellenemedi.');
    }
  } else if (faturaNo) {
    const { data: updated, error } = await supabase
      .from('stok_islemler')
      .update({ musteri_adi: yeniAd })
      .eq('fatura_no', faturaNo)
      .eq('musteri_adi', BEKLEYEN_MUSTERI_ADI)
      .select('id')
      .maybeSingle();
    if (error) fail(error, 'Fişteki müşteri adı güncellenemedi.');
    if (!updated) throw new Error('Güncellenecek "İsim Bekleniyor" fişi bulunamadı.');
  }

  // Seri takipli hazır cihaz çıkışında cihaz sicilinde de müşteri adı tutulur.
  if (hedefFaturaNo) {
    const { error } = await supabase
      .from('stok_cihazlar')
      .update({ musteri_adi: yeniAd })
      .eq('fatura_no', hedefFaturaNo)
      .eq('musteri_adi', BEKLEYEN_MUSTERI_ADI);
    if (error) fail(error, 'Cihaz kayıtlarındaki müşteri adı güncellenemedi.');
  } else if (seriNolar.length > 0) {
    const { error } = await supabase
      .from('stok_cihazlar')
      .update({ musteri_adi: yeniAd })
      .in('seri_no', seriNolar)
      .eq('musteri_adi', BEKLEYEN_MUSTERI_ADI);
    if (error) fail(error, 'Cihaz kayıtlarındaki müşteri adı güncellenemedi.');
  }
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
export async function findDeviceBySerial(seriNoInput: string): Promise<StokCihaz | null> {
  const adaylar = serialLookupCandidates(seriNoInput);
  if (adaylar.length === 0) return null;

  const { data, error } = await supabase
    .from('stok_cihazlar')
    .select('*, stok_models(kisa_ad, tam_ad)')
    .in('seri_no', adaylar)
    .limit(adaylar.length);
  if (error) fail(error, 'Seri no sorgulanamadı.');

  const kayitlar = (data || []) as StokCihaz[];
  const eslesen = adaylar.map((aday) => kayitlar.find((kayit) => kayit.seri_no === aday)).find(Boolean);
  return eslesen || kayitlar[0] || null;
}

// ---------------------------------------------------------------- TEST RAPORLARI

const TEST_RAPORU_TABLO_MESAJI =
  'Test raporu tablosu bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v31_test_raporu.sql dosyasını çalıştırın.';

/** Yeni tablo henüz oluşturulmadıysa anlaşılır mesaj vermek için. */
function testRaporuTablosuYok(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /could not find the table|relation .* does not exist|schema cache/i.test(error.message || '')
  );
}

/** Barkod okutulan cihazın test raporunu seri numarasına bağlı olarak kaydeder. */
export async function saveStokTestRaporu(input: StokTestRaporuInput): Promise<StokTestRaporu> {
  requireStokAdmin();
  const { data, error } = await supabase
    .from('stok_test_raporlari')
    .insert({
      seri_no: input.seri_no.trim(),
      cihaz_id: input.cihaz_id || null,
      model: input.model?.trim() || null,
      test_standi: input.test_standi.trim(),
      voltaj: input.voltaj ?? null,
      sure_dk: input.sure_dk ?? null,
      sonuc: input.sonuc,
      aciklama: input.aciklama?.trim() || null,
      operator: input.operator?.trim() || null,
    })
    .select('*')
    .single();

  if (error) {
    if (testRaporuTablosuYok(error)) throw new Error(TEST_RAPORU_TABLO_MESAJI);
    fail(error, 'Test raporu kaydedilemedi.');
  }
  return data as StokTestRaporu;
}

/** Bir seri numarasına ait test raporlarını (yeniden eskiye) döndürür. */
export async function fetchStokTestRaporlari(seriNoInput: string): Promise<StokTestRaporu[]> {
  const adaylar = serialLookupCandidates(seriNoInput);
  if (adaylar.length === 0) return [];

  const { data, error } = await supabase
    .from('stok_test_raporlari')
    .select('*')
    .in('seri_no', adaylar)
    .order('test_tarihi', { ascending: false });

  if (error) {
    if (testRaporuTablosuYok(error)) throw new Error(TEST_RAPORU_TABLO_MESAJI);
    fail(error, 'Test raporları yüklenemedi.');
  }
  return (data || []) as StokTestRaporu[];
}

/** Teknik servis formunu seri numarasına göre doldurmak için kullanılan bilgiler. */
export interface SerialLookupResult {
  seriNo: string;
  /** Herhangi bir kaynakta (stok / sipariş / servis) eşleşme bulundu mu? */
  found: boolean;
  /** stok_cihazlar.durum (ör. hazir_stok / musteride). */
  durum: string | null;
  /** Bulunan müşteri adı. */
  musteriAdi: string | null;
  /** Telefon / sipariş / eski servis kaydından gelen telefon. */
  telefon: string | null;
  /** Sipariş veya müşteri kaydından gelen e-posta. */
  email: string | null;
  /** stok_models veya sipariş/servis kaydından gelen marka/model. */
  modelAdi: string | null;
  /** stok_islemler.fatura_no */
  fisNo: string | null;
  /** stok_islemler.fatura_tarihi veya kayıt tarihi */
  cikisTarihi: string | null;
  /** Eşleşmenin geldiği kaynak. */
  kaynak: 'stok' | 'siparis' | 'servis' | null;
}

type VeriKaydi = Record<string, any>;

function kayitNesnesi(value: unknown): VeriKaydi | null {
  if (Array.isArray(value)) return (value[0] as VeriKaydi) || null;
  if (value && typeof value === 'object') return value as VeriKaydi;
  return null;
}

function ilkDeger(kayit: VeriKaydi | null, keys: string[]): string | null {
  if (!kayit) return null;
  for (const key of keys) {
    const value = kayit[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  }
  return null;
}

function ilikeDeseni(value: string): string {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}

function kayitSeriIceriyor(kayit: VeriKaydi, adaylar: string[]): boolean {
  return adaylar.some((aday) => {
    const aranan = aday.toUpperCase();
    const degerleriIceriyor = (value: unknown): boolean => {
      if (value == null) return false;
      if (typeof value === 'string') return value.toUpperCase().includes(aranan);
      if (Array.isArray(value)) return value.some(degerleriIceriyor);
      if (typeof value === 'object') return kayitSeriIceriyor(value as VeriKaydi, [aday]);
      return false;
    };
    return Object.values(kayit).some(degerleriIceriyor);
  });
}

function bosAlanlariDoldur(hedef: SerialLookupResult, kaynak: Partial<SerialLookupResult>): void {
  if (!hedef.found && kaynak.found) hedef.found = true;
  if (!hedef.musteriAdi && kaynak.musteriAdi) hedef.musteriAdi = kaynak.musteriAdi;
  if (!hedef.telefon && kaynak.telefon) hedef.telefon = kaynak.telefon;
  if (!hedef.email && kaynak.email) hedef.email = kaynak.email;
  if (!hedef.modelAdi && kaynak.modelAdi) hedef.modelAdi = kaynak.modelAdi;
  if (!hedef.kaynak && kaynak.kaynak) hedef.kaynak = kaynak.kaynak;
}

async function siparisleSeriBul(
  adaylar: string[]
): Promise<Partial<SerialLookupResult> | null> {
  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .order('id', { ascending: false })
    .limit(500);
  if (error) return null;

  const kayit = ((data || []) as VeriKaydi[]).find((row) => kayitSeriIceriyor(row, adaylar));
  if (!kayit) return null;

  return {
    found: true,
    musteriAdi: ilkDeger(kayit, ['customer_name', 'musteri_adi', 'ad_soyad', 'full_name']),
    telefon: ilkDeger(kayit, ['phone', 'telefon', 'customer_phone']),
    email: ilkDeger(kayit, ['email', 'eposta', 'mail']),
    modelAdi: ilkDeger(kayit, ['model', 'product', 'cihaz', 'urun']),
    kaynak: 'siparis',
  };
}

async function eskiServisleSeriBul(
  adaylar: string[]
): Promise<Partial<SerialLookupResult> | null> {
  const { data, error } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) return null;

  const kayit = ((data || []) as VeriKaydi[]).find((row) => kayitSeriIceriyor(row, adaylar));
  if (!kayit) return null;

  const musteri = kayitNesnesi(kayit.customers);
  const epostaKeys = ['email', 'eposta', 'e_mail', 'mail'];
  return {
    found: true,
    musteriAdi:
      ilkDeger(musteri, ['ad_soyad', 'full_name', 'name']) ||
      ilkDeger(kayit, ['ad_soyad', 'musteri_adi', 'customer_name']),
    telefon:
      ilkDeger(musteri, ['telefon', 'phone']) || ilkDeger(kayit, ['telefon', 'phone']),
    email: ilkDeger(musteri, epostaKeys) || ilkDeger(kayit, epostaKeys),
    modelAdi: ilkDeger(kayit, ['marka_model', 'brand_model', 'cihaz_adi', 'model']),
    kaynak: 'servis',
  };
}

async function musteriIletisimBul(
  musteriAdi: string | null,
  telefon: string | null = null
): Promise<Partial<SerialLookupResult> | null> {
  if (!musteriAdi && !telefon) return null;

  const sorgular: any[] = [];
  if (musteriAdi) {
    sorgular.push(
      supabase.from('customers').select('*').ilike('ad_soyad', ilikeDeseni(musteriAdi)).limit(10)
    );
  }
  if (telefon) {
    sorgular.push(supabase.from('customers').select('*').eq('telefon', telefon).limit(10));
  }

  const sonuclar = await Promise.allSettled(sorgular);
  const kayitlar: VeriKaydi[] = [];
  for (const sonuc of sonuclar) {
    const yanit = sonuc.status === 'fulfilled' ? (sonuc.value as any) : null;
    if (yanit && !yanit.error && Array.isArray(yanit.data)) {
      kayitlar.push(...(yanit.data as VeriKaydi[]));
    }
  }
  if (kayitlar.length === 0) return null;

  const eslesen =
    (musteriAdi &&
      kayitlar.find(
        (row) =>
          String(row.ad_soyad || '')
            .toLocaleLowerCase('tr-TR')
            .trim() === musteriAdi.toLocaleLowerCase('tr-TR')
      )) ||
    kayitlar[0];

  return {
    telefon: ilkDeger(eslesen, ['telefon', 'phone', 'telefon_no']),
    email: ilkDeger(eslesen, ['email', 'eposta', 'e_mail', 'mail']),
  };
}

/**
 * Seri no -> cihaz + fiş + model + müşteri iletişim bilgileri.
 * Yeni tablo/kolon kullanılmaz; mevcut stok_cihazlar, stok_islemler,
 * stok_models, jobs, devices ve customers kayıtları salt okunur sorgulanır.
 * Eski uzun seriler normalize edilmeden birebir de aranır.
 */
export async function lookupServiceDeviceBySerial(seriNoInput: string): Promise<SerialLookupResult> {
  const adaylar = serialLookupCandidates(seriNoInput);
  const seriNo = adaylar[0] || '';
  const bos: SerialLookupResult = {
    seriNo,
    found: false,
    durum: null,
    musteriAdi: null,
    telefon: null,
    email: null,
    modelAdi: null,
    fisNo: null,
    cikisTarihi: null,
    kaynak: null,
  };
  if (!seriNo) return bos;

  // maybeSingle() kayıt yoksa PGRST116 döner; birden fazla aday için .in kullanıyoruz.
  const { data: cihazData, error: cihazError } = await supabase
    .from('stok_cihazlar')
    .select('*, stok_models(kisa_ad, tam_ad)')
    .in('seri_no', adaylar)
    .limit(adaylar.length);
  if (cihazError && cihazError.code !== 'PGRST116') fail(cihazError, 'Seri no sorgulanamadı.');

  const cihazlar = (cihazData || []) as StokCihaz[];
  const cihaz =
    adaylar.map((aday) => cihazlar.find((kayit) => kayit.seri_no === aday)).find(Boolean) ||
    cihazlar[0] ||
    null;

  let fis: any = null;
  for (const aday of adaylar) {
    const { data: islemler, error } = await supabase
      .from('stok_islemler')
      .select('fatura_no, fatura_tarihi, musteri_adi, created_at, hedef, stok_models(kisa_ad, tam_ad)')
      .contains('seri_nolar', [aday])
      .order('created_at', { ascending: false })
      .limit(1);
    // Fiş sorgusu hata verirse form yine de cihaz/model bilgisiyle doldurulabilsin.
    if (!error && islemler && islemler.length > 0) {
      fis = islemler[0];
      break;
    }
  }

  const model = cihaz?.stok_models || fis?.stok_models || null;
  const modelAdi = model
    ? model.tam_ad
      ? `${model.kisa_ad} — ${model.tam_ad}`
      : model.kisa_ad
    : null;

  const sonuc: SerialLookupResult = {
    seriNo,
    found: Boolean(cihaz || fis),
    durum: cihaz?.durum || null,
    musteriAdi: fis?.musteri_adi || cihaz?.musteri_adi || null,
    telefon: null,
    email: null,
    modelAdi,
    fisNo: fis?.fatura_no || cihaz?.fatura_no || null,
    cikisTarihi: fis?.fatura_tarihi || fis?.created_at || null,
    kaynak: cihaz || fis ? 'stok' : null,
  };

  // Sipariş / eski servis ek kaynaklar; biri hata verirse ana stok sonucu yine
  // de formu doldurabilsin. Müşteri iletişim sorgusu bu kaynakların bulduğu
  // isim/telefonla yapılır; böylece yalnızca servis kaydı varsa da e-posta gelir.
  const ekKaynaklar = await Promise.allSettled([
    siparisleSeriBul(adaylar),
    eskiServisleSeriBul(adaylar),
  ]);
  for (const ek of ekKaynaklar) {
    if (ek.status === 'fulfilled' && ek.value) bosAlanlariDoldur(sonuc, ek.value);
  }

  if (!sonuc.telefon || !sonuc.email) {
    const musteriBilgisi = await musteriIletisimBul(sonuc.musteriAdi, sonuc.telefon);
    if (musteriBilgisi) bosAlanlariDoldur(sonuc, musteriBilgisi);
  }

  return sonuc;
}

export async function fetchMovements(limit = 200): Promise<StokHareket[]> {
  const { data, error } = await supabase
    .from('stok_hareketler')
    .select('*, stok_parts(ad, kod), stok_models(kisa_ad)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error, 'Stok hareketleri yüklenemedi.');
  return (data || []) as StokHareket[];
}

export async function fetchTransactions(limit = 100): Promise<StokIslem[]> {
  const { data, error } = await supabase
    .from('stok_islemler')
    .select(
      '*, stok_models(kisa_ad, tam_ad), stok_islem_kalemleri(*, stok_parts(ad, birim, kod))'
    )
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
      // Aksesuarlar cihaz üretimine ait darboğazlara girmez.
      if (!part || isAksesuar(part)) continue;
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

// ---------------------------------------------------------------- KART DİZGİ

/** Dizgi RPC'leri eksikse kullanıcıya çalıştırılacak SQL dosyasını söyler. */
function dizgiRpcError(error: { message?: string } | null, fallback: string): Error {
  if (/could not find the function|function .* does not exist/i.test(error?.message || '')) {
    return new Error(
      'Dizgi takip fonksiyonları bulunamadı. Supabase SQL Editor üzerinde supabase/stok_schema_v17_kart_dizgi.sql, supabase/stok_schema_v20_dizgi_portal_ara_stok.sql, supabase/stok_schema_v23_kk_kabul_red_ve_uretim_talebi.sql, supabase/stok_schema_v26_dizgi_ara_stok_ekle.sql ve supabase/stok_schema_v33_dip_aktarimlari.sql dosyalarını sırayla çalıştırın.'
    );
  }
  return new Error(error?.message || fallback);
}

function normalizeDizgiPublic(data: unknown): DizgiPublicKayit {
  const raw = (data || {}) as Partial<DizgiPublicKayit>;
  return {
    ...raw,
    id: String(raw.id || ''),
    takip_kodu: String(raw.takip_kodu || ''),
    part_ad: String(raw.part_ad || 'Parça'),
    adet: Number(raw.adet || 0),
    firma_sorumlu: dizgiFirmaAdi(raw.firma_sorumlu),
    durum: (raw.durum || 'gonderildi') as DizgiDurumu,
    hatali_adet: Number(raw.hatali_adet || 0),
    ara_stok_karsilanan_adet: Number(raw.ara_stok_karsilanan_adet || 0),
    dip_aktarilan_adet: Number(raw.dip_aktarilan_adet || 0),
    dip_kalan_adet:
      raw.dip_kalan_adet === null || raw.dip_kalan_adet === undefined
        ? Math.max(0, Number(raw.adet || 0) - Number(raw.dip_aktarilan_adet || 0))
        : Number(raw.dip_kalan_adet),
    dip_aktarimlari: Array.isArray(raw.dip_aktarimlari) ? raw.dip_aktarimlari : [],
    durum_gecmisi: Array.isArray(raw.durum_gecmisi) ? raw.durum_gecmisi : [],
  } as DizgiPublicKayit;
}

/** İç yönetim ekranı: tüm dizgi emirleri (kart adı ve koduyla). */
export async function fetchDizgiEmirleri(): Promise<StokDizgi[]> {
  const { data, error } = await supabase
    .from('stok_kart_dizgi')
    .select('*, stok_parts(ad, kod)')
    .order('created_at', { ascending: false });
  if (error) fail(error, 'Kart dizgi emirleri yüklenemedi.');
  return ((data || []) as StokDizgi[]).map((row) => ({
    ...row,
    firma_sorumlu: dizgiFirmaAdi(row.firma_sorumlu),
  }));
}

/** Dış link: giriş yapmadan iş paketini okur. */
export async function getDizgiPublic(token: string): Promise<DizgiPublicKayit> {
  const { data, error } = await supabase.rpc('stok_dizgi_public_get', {
    p_token: token.trim(),
  });
  if (error) throw dizgiRpcError(error, 'Takip linki okunamadı.');
  return normalizeDizgiPublic(data);
}

/** Dış link: yalnızca sıradaki aşamaya geçiş (sunucu tarafı kilitli).
 *  `smd_ara_stokta` → `dip_devredildi` geçişinde opsiyonel `adet` ile kısmi DIP
 *  başlangıcı desteklenir. v33'te `aktarimNo` ile tek bir DIP aktarımı ilerletilir. */
export async function updateDizgiPublic(
  token: string,
  durum: DizgiDurumu,
  not?: string | null,
  adet?: number | null,
  aktarimNo?: number | null
): Promise<DizgiPublicKayit> {
  // Hedef aşamaya göre yetki kontrolü:
  // SMD aşamaları (sira <= 2): SMD yetkisi
  // DIP aşamaları (siira >= 3): DIP yetkisi
  // Eski 'dizgi' rolü her ikisini de kapsar (requireDizgiStepAccess)
  const smdDurumlari: DizgiDurumu[] = ['smd_teslim_alindi', 'smd_diziliyor'];
  const dipDurumlari: DizgiDurumu[] = ['dip_devredildi', 'dip_diziliyor', 'ewatt_devredildi'];
  
  if (smdDurumlari.includes(durum)) {
    requireSmdStepAccess();
  } else if (dipDurumlari.includes(durum)) {
    requireDipStepAccess();
  } else {
    requireDizgiStepAccess();
  }
  
  const { data, error } = await supabase.rpc('stok_dizgi_public_update', {
    p_token: token.trim(),
    p_durum: durum,
    p_not: not?.trim() || null,
    p_adet: adet === null || adet === undefined ? null : Math.trunc(Number(adet)),
    p_aktarim_no:
      aktarimNo === null || aktarimNo === undefined ? null : Math.trunc(Number(aktarimNo)),
  });
  if (error) throw dizgiRpcError(error, 'Aşama güncellenemedi.');
  return normalizeDizgiPublic(data);
}

/** Yönetim ekranı: tek bir DIP aktarımını ilerletir (aktarım bazlı kilit). */
export async function guncelleDizgiDipAktarim(input: {
  id: string;
  aktarimNo: number;
  durum: 'dip_diziliyor' | 'ewatt_devredildi';
  not?: string | null;
  yapan: string;
}): Promise<void> {
  requireStokAdmin();
  const { error } = await supabase.rpc('stok_dizgi_dip_aktarim_guncelle', {
    p_id: input.id,
    p_aktarim_no: Math.trunc(Number(input.aktarimNo)),
    p_durum: input.durum,
    p_not: input.not?.trim() || null,
    p_yapan: input.yapan.trim() || null,
  });
  if (error) throw dizgiRpcError(error, 'DIP aktarımı güncellenemedi.');
}

export interface DizgiQcInput {
  id: string;
  saglamAdet: number;
  hataliAdet: number;
  not?: string | null;
  yapan: string;
}

/**
 * İç QC onayı: tek transaction'da QC bilgilerini yazar ve yalnızca
 * sağlam adet kadar stok girişi hareketi oluşturur.
 */
export async function onaylaDizgiQc(input: DizgiQcInput): Promise<void> {
  requireStokAdmin();
  const { error } = await supabase.rpc('stok_dizgi_qc_onayla', {
    p_id: input.id,
    p_saglam: Math.trunc(Number(input.saglamAdet) || 0),
    p_hatali: Math.trunc(Number(input.hataliAdet) || 0),
    p_not: input.not?.trim() || null,
    p_yapan: input.yapan.trim() || null,
  });
  if (error) throw dizgiRpcError(error, 'Kalite kontrol onayı kaydedilemedi.');
}

/** SMD bitişi: tüm adet doğrudan DIP'e veya DIP ara stoğa alınır. */
/** SMD bitişi: tüm adet doğrudan DIP'e veya DIP ara stoğa alınır.
 *  v35: opsiyonel sağlam/fire ayrımı; null ise paket tamamı sağlam kabul edilir. */
export async function tamamlaDizgiSmd(
  token: string,
  secenek: 'direkt' | 'ara_stok',
  not?: string | null,
  saglamAdet?: number | null,
  fireAdet?: number
): Promise<DizgiPublicKayit> {
  requireSmdStepAccess();
  const { data, error } = await supabase.rpc('stok_dizgi_smd_tamamla', {
    p_token: token.trim(),
    p_secenek: secenek,
    p_not: not?.trim() || null,
    p_saglam_adet: saglamAdet === null || saglamAdet === undefined ? null : Math.trunc(Number(saglamAdet)),
    p_fire_adet: fireAdet === null || fireAdet === undefined ? 0 : Math.trunc(Number(fireAdet)),
  });
  if (error) throw dizgiRpcError(error, 'SMD tamamlama kaydedilemedi.');
  return normalizeDizgiPublic(data);
}
export async function fetchDizgiAraStok(): Promise<DizgiAraStokBakiyesi[]> {
  const { data, error } = await supabase
    .from('ewatt_dizgi_portal_feed')
    .select('*')
    .eq('kayit_turu', 'ara_stok')
    .order('adet', { ascending: false });
  if (error) {
    if (/could not find the table|relation .* does not exist/i.test(error.message || '')) return [];
    fail(error, 'DIP ara stok bakiyeleri yüklenemedi.');
  }
  return ((data || []) as DizgiPortalKayit[]).map((row) => ({
    id: row.id,
    part_id: row.part_id,
    part_ad: row.part_ad,
    part_kod: row.part_kod,
    adet: Number(row.adet || 0),
    son_takip_kodu: row.takip_kodu,
    updated_at: row.updated_at,
  }));
}

/** Dizgi Atölyesi canlı akışı: yalnızca dizgi paketleri ve ara stok satırları. */
export async function fetchDizgiPortalFeed(): Promise<DizgiPortalKayit[]> {
  const { data, error } = await supabase
    .from('ewatt_dizgi_portal_feed')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) throw fail(error, 'Dizgi Atölyesi verileri yüklenemedi.');
  return (data || []) as DizgiPortalKayit[];
}

/** Portal canlı akışı: postgres_changes ile besleme tablosunu izler. */
export function aboneDizgiPortal(
  onChange: (kayit: DizgiPortalKayit, eventType: string) => void
): () => void {
  const kanalAdi =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? `ewatt-dizgi-portal-canli-${crypto.randomUUID()}`
      : `ewatt-dizgi-portal-canli-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const channel = supabase
    .channel(kanalAdi)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'ewatt_dizgi_portal_feed' },
      (payload) => {
        const row = (payload.new || payload.old) as DizgiPortalKayit | null;
        if (row?.id) onChange(row, payload.eventType);
      }
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

export interface DizgiAraStokCekInput {
  partId: string;
  adet: number;
  firmaSorumlu: string;
  not?: string | null;
  /** v33: Verilirse yeni paket açılmaz; aynı takip numarasına yeni DIP aktarımı eklenir. */
  dizgiId?: string | null;
}

/** DIP yetkisi: ara stoktan seçilen adedi düşer ve canlı DIP iş paketi açar.
 *  Stok Admin, DIP Atölyesi ve eski Dizgi Atölyesi (geri uyumluluk) erişebilir. */
export async function cekDizgiAraStok(
  input: DizgiAraStokCekInput
): Promise<DizgiAraStokCekSonucu> {
  requireDipStepAccess();
  const adet = Math.trunc(Number(input.adet) || 0);
  if (adet <= 0) throw new Error('Çekilecek adet 0’dan büyük olmalıdır.');
  const { data, error } = await supabase.rpc('stok_dizgi_ara_stok_cek', {
    p_part_id: input.partId,
    p_adet: adet,
    p_firma_sorumlu: input.firmaSorumlu.trim() || DIZGI_FASON_VARSAYILAN,
    p_not: input.not?.trim() || null,
    p_dizgi_id: input.dizgiId?.trim() || null,
  });
  if (error) throw dizgiRpcError(error, 'DIP ara stoktan adet çekilemedi.');
  return data as DizgiAraStokCekSonucu;
}

export interface DizgiAraStokEkleInput {
  partId: string;
  adet: number;
  /** Serbest açıklama; ara stok satırında saklanır. */
  aciklama?: string | null;
  /** Kaynak bilgisi (örn. tedarikçi, sayım); açıklamaya eklenir. */
  kaynak?: string | null;
  olusturan?: string | null;
}

/**
 * Admin: DIP ara stoğa manuel adet ekler. Bakiye artırılır ve hareket
 * geçmişine `duzeltme` kaydı yazılır (tek transaction).
 */
export async function ekleDizgiAraStok(
  input: DizgiAraStokEkleInput
): Promise<DizgiAraStokEkleSonucu> {
  requireStokAdmin();
  const adet = Math.trunc(Number(input.adet) || 0);
  if (adet <= 0) throw new Error('Eklenecek adet 0’dan büyük olmalıdır.');
  const { data, error } = await supabase.rpc('stok_dizgi_ara_stok_ekle', {
    p_part_id: input.partId,
    p_adet: adet,
    p_aciklama: input.aciklama?.trim() || null,
    p_kaynak: input.kaynak?.trim() || null,
    p_olusturan: input.olusturan?.trim() || null,
  });
  if (error) throw dizgiRpcError(error, 'DIP ara stoğa adet eklenemedi.');
  return data as DizgiAraStokEkleSonucu;
}

// --------------------------------------------------- AKILLI ÜRETİM TALEBİ / KK

export interface DizgiUretimTalebiInput {
  partId: string;
  adet: number;
  firmaSorumlu: string;
  not?: string | null;
}

export interface DizgiUretimTalebiSonucu {
  /** Tek kaydın kimliği ve tek takip numarası (tüm aşamalarda değişmez). */
  id: string;
  takip_kodu: string;
  public_token: string;
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  adet: number;
  istenen_adet: number;
  dip_adet: number;
  smd_adet: number;
  kalan_ara_stok: number;
  durum: DizgiDurumu;
  /** Geriye dönük uyumluluk: tek akışta ikisi de aynı `takip_kodu`nu döner. */
  dip_takip_kodu: string | null;
  smd_takip_kodu: string | null;
}

/**
 * Akıllı üretim talebi: mevcut DIP ara stok kadarını DIP'e sayar, kalanını
 * SMD'ye ayırır ve TÜM süreç için tek kayıt / tek takip kodu oluşturur.
 * RPC bulunamazsa v27 migrasyonunu söyler.
 */
export async function olusturDizgiUretimTalebi(
  input: DizgiUretimTalebiInput
): Promise<DizgiUretimTalebiSonucu> {
  requireStokAdmin();
  const adet = Math.trunc(Number(input.adet) || 0);
  if (adet <= 0) throw new Error('Talep adedi 0’dan büyük olmalıdır.');
  const { data, error } = await supabase.rpc('stok_dizgi_uretim_talebi', {
    p_part_id: input.partId,
    p_adet: adet,
    p_firma_sorumlu: input.firmaSorumlu.trim() || DIZGI_FASON_VARSAYILAN,
    p_not: input.not?.trim() || null,
  });
  if (error) throw dizgiRpcError(error, 'Üretim talebi oluşturulamadı.');
  return data as DizgiUretimTalebiSonucu;
}

export interface DizgiKkOnayInput {
  id: string;
  kabulAdet: number;
  redAdet: number;
  redNot?: string | null;
  yapan: string;
  /** v33: Belirli bir DIP aktarımının KK'si. Boşsa tek bekleyen aktarım seçilir. */
  aktarimNo?: number | null;
}

export interface DizgiKkOnaySonucu {
  id: string;
  takip_kodu: string;
  part_ad: string;
  durum: string;
  kabul_adet: number;
  red_adet: number;
  red_not: string | null;
  /** v33: KK'si tamamlanan DIP aktarımının sıra numarası. */
  aktarim_no?: number | null;
  /** v33: Paketteki tüm aktarımların kabul/red toplamları. */
  toplam_kabul?: number | null;
  toplam_red?: number | null;
  /** v33: Paketteki tüm aktarımlar KK'den geçti mi? */
  tum_aktarimlar_tamam?: boolean;
}

/**
 * KK kabul/red onayı: kabul + red aktarım adedine eşit olmalı; yalnızca kabul
 * edilen adet ana stoğa hareket olarak yazılır (tek transaction). v33'te her
 * DIP aktarımı ayrı ayrı doğrulanır.
 */
export async function onaylaDizgiKk(input: DizgiKkOnayInput): Promise<DizgiKkOnaySonucu> {
  requireStokAdmin();
  const { data, error } = await supabase.rpc('stok_dizgi_kk_kabul_red', {
    p_id: input.id,
    p_kabul: Math.trunc(Number(input.kabulAdet) || 0),
    p_red: Math.trunc(Number(input.redAdet) || 0),
    p_red_not: input.redNot?.trim() || null,
    p_yapan: input.yapan.trim() || null,
    p_aktarim_no:
      input.aktarimNo === null || input.aktarimNo === undefined
        ? null
        : Math.trunc(Number(input.aktarimNo)),
  });
  if (error) throw dizgiRpcError(error, 'Kalite kontrol kabul/red kaydedilemedi.');
  return data as DizgiKkOnaySonucu;
}

/* ------------------------------------------------------------------ */
/* Kart Dizgi yönetim paneli için salt okunur ek veriler                */
/* ------------------------------------------------------------------ */

/**
 * KK kabul/red alanlarını admin tarafında okur. Erişim anahtarı (public_token)
 * seçilmez; hata durumunda boş döner ve ekran mevcut paket listesine düşer.
 */
type DizgiParcelaIliskisi = Array<{ ad: string; kod?: string | null }> | {
  ad: string;
  kod?: string | null;
} | null;

function tekParca(response: DizgiParcelaIliskisi | undefined): { ad: string; kod?: string | null } | null {
  return Array.isArray(response) ? response[0] ?? null : response ?? null;
}

export async function fetchDizgiKkDetaylari(): Promise<DizgiKkDetay[]> {
  requireStokAdmin();
  const { data, error } = await supabase
    .from('stok_kart_dizgi')
    .select(
      'id,takip_kodu,part_id,adet,durum,saglam_adet,hatali_adet,qc_notu,qc_yapan,kk_kabul_adet,kk_red_adet,kk_red_notu,dip_aktarilan_adet,dip_aktarimlari,durum_gecmisi,created_at,updated_at,completed_at,stok_parts(ad,kod)'
    )
    .order('created_at', { ascending: false });
  if (error) {
    throw new Error(`KK detayları okunamadı: ${error.message || 'Bilinmeyen hata'}`);
  }
  type Satir = Omit<DizgiKkDetay, 'stok_parts'> & { stok_parts?: DizgiParcelaIliskisi };
  const satirlar = (data || []) as unknown as Satir[];
  return satirlar.map((satir) => ({ ...satir, stok_parts: tekParca(satir.stok_parts) }));
}

/** DIP ara stok hareket geçmişi (salt okunur). */
export async function fetchDizgiAraStokHareketleri(): Promise<DizgiAraStokHareketi[]> {
  requireStokAdmin();
  const { data, error } = await supabase
    .from('stok_dizgi_ara_stok_hareketler')
    .select('id,part_id,miktar,neden,takip_kodu,olusturan,created_at,stok_parts(ad,kod)')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) {
    throw new Error(`Ara stok hareketleri okunamadı: ${error.message || 'Bilinmeyen hata'}`);
  }
  type Satir = Omit<DizgiAraStokHareketi, 'stok_parts'> & { stok_parts?: DizgiParcelaIliskisi };
  const satirlar = (data || []) as unknown as Satir[];
  return satirlar.map((satir) => ({ ...satir, stok_parts: tekParca(satir.stok_parts) }));
}

// ---------------------------------------------------------------------------
// Fiş / Cihaz Sicili dijital imzaları (public.fis_imzalar)
// ---------------------------------------------------------------------------

/**
 * İki imzayı belgeye kalıcı olarak kaydeder. Aynı belge yeniden imzalanırsa
 * mevcut satır güncellenir (unique: document_type + document_key).
 */
export async function saveFisImzalar(
  belgeTuru: FisImzaBelgeTuru,
  belgeKey: string,
  veri: FisImzaVerisi
): Promise<void> {
  const key = String(belgeKey || '').trim();
  if (!key) throw new Error('İmza kaydedilemedi: belge anahtarı boş.');
  if (!veri.editorSignatureBase64 || !veri.receiverSignatureBase64) {
    throw new Error('İmza kaydedilemedi: düzenleyen ve teslim alan imzaları zorunludur.');
  }

  const { error } = await supabase.from('fis_imzalar').upsert(
    {
      document_type: belgeTuru,
      document_key: key,
      editor_signature_base64: veri.editorSignatureBase64,
      receiver_signature_base64: veri.receiverSignatureBase64,
      signed_at: veri.signedAt,
      signed_by_name: veri.signedByName,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'document_type,document_key' }
  );

  if (error) {
    console.error('[stokApi] saveFisImzalar error:', error);
    throw new Error(
      `İmzalar kaydedilemedi: ${error.message || 'Bilinmeyen hata'}. ` +
        'supabase/migrations/stok_fis_imzalar.sql dosyasını çalıştırın.'
    );
  }
}

/** Belge anahtarı -> kayıtlı imza eşlemesi. Eski fişlerde kayıt yoksa boş Map. */
export async function getFisImzalar(
  belgeTuru: FisImzaBelgeTuru,
  belgeKeys: string[]
): Promise<Map<string, FisImzaVerisi>> {
  const keys = [...new Set(belgeKeys.map((key) => String(key || '').trim()).filter(Boolean))];
  const sonuc = new Map<string, FisImzaVerisi>();
  if (!keys.length) return sonuc;

  // Herkese açık müşteri ekranında oturum yoktur; fis_imzalar tablosuna
  // `anon` rolüyle istek atıp 42501 üretmek yerine imzasız devam et.
  const { data: authData } = await supabase.auth.getSession();
  if (!authData?.session) return sonuc;

  const { data, error } = await supabase
    .from('fis_imzalar')
    .select('document_key,editor_signature_base64,receiver_signature_base64,signed_at,signed_by_name')
    .eq('document_type', belgeTuru)
    .in('document_key', keys);

  if (error) {
    console.error('[stokApi] getFisImzalar error:', error);
    return sonuc;
  }

  type Satir = {
    document_key: string;
    editor_signature_base64: string;
    receiver_signature_base64: string;
    signed_at: string;
    signed_by_name: string;
  };
  for (const satir of ((data || []) as unknown as Satir[])) {
    sonuc.set(satir.document_key, {
      editorSignatureBase64: satir.editor_signature_base64,
      receiverSignatureBase64: satir.receiver_signature_base64,
      signedAt: satir.signed_at,
      signedByName: satir.signed_by_name,
    });
  }
  return sonuc;
}
