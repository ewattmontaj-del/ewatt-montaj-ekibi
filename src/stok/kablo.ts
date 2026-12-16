// Ortak kablo / koli havuzu yardımcıları.
// Veritabanına yeni kolon eklenmez: kablo uzunluğu parça adında saklanır
// (örn. "22 kW kablo 7 metre") ve buradan okunur. Model veya güç (3.5 kW,
// 7.4 kW, 22 kW vb.) farkı gözetilmez; türü "kablo" olan her parça aynı
// metre alanını ve "X metre" rozetini kullanır.

import type { BomRow } from './stokApi';
import { parcaKodu } from './parcaKodu';
import { StokPart } from './types';

export const KABLO_TURU = 'kablo';
export type KabloTipi = '' | 'giris' | 'cikis';

/** Ad içindeki metre ifadesi: "5 metre", "7.5 metre" veya "3,5 metre". */
const METRE_IFADESI = /(?:^|\s)(\d+(?:[.,]\d+)?)\s*metre\b/i;
/** Ad içindeki opsiyonel kablo tipi ifadesi (Türkçe büyük/küçük harf duyarsız). */
const KABLO_TIPI_IFADESI = /(?:^|\s)(giriş|giris|çıkış|cikis)\s+kablo\b/i;

function asciiFoldTr(s: string): string {
  return (s || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .toLowerCase();
}

export interface KabloBilgisi {
  metre: number | null;
  /** "22 kW kablo 7 metre" adındaki "22 kW" bölümü. */
  onEk: string;
  /** Opsiyonel kablo tipi: giriş/çıkış/belirtilmedi. */
  tip: KabloTipi;
}

export function normalizeKabloTipi(value: string | null | undefined): KabloTipi {
  const v = (value || '').trim().toLocaleLowerCase('tr-TR');
  if (!v) return '';
  if (v.includes('giriş') || v.includes('giris')) return 'giris';
  if (v.includes('çıkış') || v.includes('cikis')) return 'cikis';
  return '';
}

export function kabloTipiEtiketi(tip: KabloTipi): string {
  if (tip === 'giris') return 'Giriş Kablo';
  if (tip === 'cikis') return 'Çıkış Kablo';
  return '';
}

export function parseKabloTipi(ad: string): KabloTipi {
  const raw = ad || '';
  const eslesen = KABLO_TIPI_IFADESI.exec(raw) || KABLO_TIPI_IFADESI.exec(asciiFoldTr(raw));
  // asciiFoldTr eşleşmesinde index/uzunluk korunur (aynı string uzunluğu), yakaladığı kelimeyi normalize ederiz.
  if (!eslesen) return '';
  return normalizeKabloTipi(eslesen[1]);
}

/** Kablo tip tokenını addan çıkarır (metreye dokunmaz). */
export function kabloTipiKaldir(ad: string): string {
  const raw = ad || '';
  // Orijinal üzerinde dene, olmazsa ascii-fold üzerinden indeks bulup aynı aralığı sil.
  const m1 = KABLO_TIPI_IFADESI.exec(raw);
  if (m1) {
    return (raw.slice(0, m1.index) + ' ' + raw.slice(m1.index + m1[0].length)).replace(/\s+/g, ' ').trim();
  }
  const folded = asciiFoldTr(raw);
  const m2 = KABLO_TIPI_IFADESI.exec(folded);
  if (m2) {
    return (raw.slice(0, m2.index) + ' ' + raw.slice(m2.index + m2[0].length)).replace(/\s+/g, ' ').trim();
  }
  return raw.replace(/\s+/g, ' ').trim();
}

/** Kablo tipini ada uygular; mevcut tip tokenı değiştirilir/eklenir, metre korunur. */
export function kabloTipiUygula(ad: string, tip: KabloTipi): string {
  const temel = kabloTemelAd(ad);
  const etiket = kabloTipiEtiketi(tip);
  const metreHam = METRE_IFADESI.exec((ad || '').trim());
  const metre = metreHam ? metreHam[0].trim() : '';
  return [temel, etiket, metre].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/** Parça adından uzunluk, tip ve önek çıkarır (tüm kablo modelleri için). */
export function parseKabloBilgisi(ad: string): KabloBilgisi {
  const metin = (ad || '').trim();
  const tip = parseKabloTipi(metin);
  const eslesen = METRE_IFADESI.exec(metin);
  const onEk = kabloTemelAd(metin);
  if (!eslesen) {
    return { metre: null, onEk, tip };
  }
  const metre = Number(eslesen[1].replace(',', '.'));
  if (!Number.isFinite(metre) || metre < 0) {
    return { metre: null, onEk, tip };
  }
  return { metre, onEk, tip };
}

/** "5", "3,5" veya "5 metre" girdisini kayıt standardı olan "5 metre"ye çevirir. */
export function kabloMetreFormatla(girdi: string | number | null | undefined): string | null {
  if (girdi === null || girdi === undefined) return null;
  const metin = String(girdi).trim();
  if (!metin) return null;
  const eslesen = /^(\d+(?:[.,]\d+)?)(?:\s*metre)?$/i.exec(metin);
  if (!eslesen) return null;
  const deger = Number(eslesen[1].replace(',', '.'));
  if (!Number.isFinite(deger) || deger < 0) return null;
  return `${deger} metre`;
}

/** Adın içindeki metre ekini kaldırır; model/güç öneği korunur. */
export function kabloMetreKaldir(ad: string): string {
  return (ad || '')
    .replace(METRE_IFADESI, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kablo adından tip, metre ve tek başına kalan "kablo" kelimesini temizler.
 * Düzenleme/kaydetme için güvenli temel adı verir (örn. "BATHU 22KW").
 * Sadece "kablo" kalan adlarda boş döner; görünen ad fallback'i ayrıca ele alınır.
 */
export function kabloTemelAd(ad: string): string {
  const tipVeMetreTemiz = kabloMetreKaldir(kabloTipiKaldir(ad || '')).replace(/\s+/g, ' ').trim();
  // Tip/metre çıkarıldıktan sonra tek başına kalan "kablo" kelimesi anlamsız tekrar oluşturur.
  const yalnizKabloKaldir = tipVeMetreTemiz
    .replace(/(^|\s)kablo(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return yalnizKabloKaldir;
}

/** Listede gösterilecek temiz kablo adı: tip ve metre tokenları çıkarılır (rozet olarak gösterilir). */
export function kabloGorunenAd(ad: string): string {
  const bilgi = parseKabloBilgisi(ad);
  const temiz = (bilgi.onEk || '').trim();
  if (temiz) return temiz;
  // Sadece tip/metre içeren eski kayıtlarda tip adı başlıkta tekrar etmesin.
  const tip = parseKabloTipi(ad);
  if (tip) return 'Kablo';
  const sadeceMetreKaldirilmis = kabloMetreKaldir(ad).trim();
  return sadeceMetreKaldirilmis || (ad || '').trim();
}

/** Kablo adını girilen uzunlukla tek bir "X metre" ekiyle kaydeder. */
export function kabloAdiOlustur(
  ad: string,
  metreGirdi: string | number | null | undefined,
  tip: KabloTipi = ''
): string {
  // Temel ad: tip/metre ve tekrar eden "kablo" kelimesi temizlenmiş kullanıcı girdisi.
  const temel = kabloTemelAd(ad);
  const etiket = kabloTipiEtiketi(tip);
  const metre = kabloMetreFormatla(metreGirdi);
  // Temel boşsa (sadece "kablo"/tip/metre vardı) ve tip seçili değilse,
  // kablo kimliğini korumak için "Kablo" temelini kullan.
  const temelSon = temel || (!etiket ? 'Kablo' : '');
  return [temelSon, etiket, metre].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function kabloMetre(part: StokPart): number | null {
  return parseKabloBilgisi(part.ad).metre;
}

export function isKablo(part: StokPart): boolean {
  return part.tur === KABLO_TURU;
}

/** Kablo listesini uzunluğa göre, uzunluğu olmayanları en sona sıralar. */
export function kabloyaGoreSirala(parts: StokPart[]): StokPart[] {
  return [...parts].sort((a, b) => {
    const am = kabloMetre(a);
    const bm = kabloMetre(b);
    if (am !== null && bm !== null && am !== bm) return am - bm;
    if (am === null && bm !== null) return 1;
    if (am !== null && bm === null) return -1;
    return a.ad.localeCompare(b.ad, 'tr');
  });
}

/** Parça araması: ad, malzeme/kart kodu, tür veya "7 metre" gibi uzunluk ifadesi. */
export function parcaAramayaUyar(part: StokPart, arama: string): boolean {
  const q = arama.trim().toLocaleLowerCase('tr-TR');
  if (!q) return true;
  if (
    part.ad.toLocaleLowerCase('tr-TR').includes(q) ||
    part.tur.toLocaleLowerCase('tr-TR').includes(q)
  ) {
    return true;
  }
  // Kod büyük harf saklanır; hem yerel hem ASCII küçük harf karşılaştırması yapılır.
  const kod = parcaKodu(part);
  if (
    kod &&
    (kod.toLocaleLowerCase('tr-TR').includes(q) || kod.toLowerCase().includes(q.toLowerCase()))
  ) {
    return true;
  }
  const metre = kabloMetre(part);
  if (metre === null) return false;
  const metreMetinleri = [String(metre), `${metre} metre`, String(metre).replace('.', ',')];
  return metreMetinleri.some((metin) => metin.toLocaleLowerCase('tr-TR').includes(q));
}

/** Bir parçanın kaç farklı modelin reçetesinde olduğu. */
export function kacModeldeKullaniliyor(bom: BomRow[], partId: string): number {
  return new Set(bom.filter((row) => row.part_id === partId).map((row) => row.model_id)).size;
}
