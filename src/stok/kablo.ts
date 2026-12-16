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
/** Ad içindeki opsiyonel kablo tipi ifadesi. */
const KABLO_TIPI_IFADESI = /(?:^|\s)(giriş|giris|çıkış|cikis)\s+kablo\b/i;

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
  const eslesen = KABLO_TIPI_IFADESI.exec(ad || '');
  return normalizeKabloTipi(eslesen?.[1]);
}

/** Kablo tip tokenını addan çıkarır (metreye dokunmaz). */
export function kabloTipiKaldir(ad: string): string {
  return (ad || '')
    .replace(KABLO_TIPI_IFADESI, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Kablo tipini ada uygular; mevcut tip tokenı değiştirilir/eklenir, metre korunur. */
export function kabloTipiUygula(ad: string, tip: KabloTipi): string {
  const temiz = kabloTipiKaldir(ad).trim();
  const etiket = kabloTipiEtiketi(tip);
  if (!etiket) return temiz;
  if (!temiz) return etiket;
  // Metre eki varsa tipten önce, temel adın sonuna yerleştir.
  const metreEslesen = METRE_IFADESI.exec(temiz);
  if (metreEslesen) {
    const on = temiz.slice(0, metreEslesen.index).trim();
    const metre = temiz.slice(metreEslesen.index).trim();
    return [on, etiket, metre].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  return `${temiz} ${etiket}`.replace(/\s+/g, ' ').trim();
}

/** Parça adından uzunluk, tip ve önek çıkarır (tüm kablo modelleri için). */
export function parseKabloBilgisi(ad: string): KabloBilgisi {
  const metin = (ad || '').trim();
  const tip = parseKabloTipi(metin);
  const eslesen = METRE_IFADESI.exec(metin);
  if (!eslesen) {
    const onEk = kabloTipiKaldir(metin).replace(/\s+kablo$/i, '').trim();
    return { metre: null, onEk, tip };
  }
  const metre = Number(eslesen[1].replace(',', '.'));
  if (!Number.isFinite(metre) || metre < 0) {
    const onEk = kabloTipiKaldir(metin).replace(/\s+kablo$/i, '').trim();
    return { metre: null, onEk, tip };
  }
  // Metre bölümünü adın içinden çıkarır; "5 metre" gibi tek başına uzunluk
  // yazılmış eski kayıtlarda da önek boş kalır.
  const onEkHam = (metin.slice(0, eslesen.index) + metin.slice(eslesen.index + eslesen[0].length))
    .trim();
  const onEk = kabloTipiKaldir(onEkHam).replace(/\s+kablo$/i, '').trim();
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

/** Kablo adını girilen uzunlukla tek bir "X metre" ekiyle kaydeder. */
export function kabloAdiOlustur(
  ad: string,
  metreGirdi: string | number | null | undefined,
  tip: KabloTipi = ''
): string {
  const tipUygulanmis = kabloTipiUygula(ad, tip);
  const temel = kabloMetreKaldir(tipUygulanmis);
  const metre = kabloMetreFormatla(metreGirdi);
  return metre && temel ? `${temel} ${metre}` : metre || temel;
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
