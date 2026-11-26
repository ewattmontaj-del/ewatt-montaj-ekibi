// Ortak kablo / koli havuzu yardımcıları.
// Veritabanına yeni kolon eklenmez: kablo uzunluğu parça adında saklanır
// (örn. "22 kW kablo 7 metre") ve buradan okunur.

import { BomRow } from './stokApi';
import { parcaKodu } from './parcaKodu';
import { StokPart } from './types';

export const KABLO_TURU = 'kablo';

export interface KabloBilgisi {
  metre: number | null;
  /** "22 kW kablo 7 metre" adındaki "22 kW" bölümü. */
  onEk: string;
}

/** Parça adından uzunluk ve önek çıkarır. */
export function parseKabloBilgisi(ad: string): KabloBilgisi {
  const eslesen = /(.*?)\s+(\d+(?:[.,]\d+)?)\s*metre\b/i.exec(ad || '');
  if (!eslesen) return { metre: null, onEk: (ad || '').trim() };
  const onEk = eslesen[1]
    .trim()
    .replace(/\s+kablo$/i, '')
    .trim();
  return { metre: Number(eslesen[2].replace(',', '.')), onEk };
}

export function kabloMetre(part: StokPart): number | null {
  return parseKabloBilgisi(part.ad).metre;
}

export function isKablo(part: StokPart): boolean {
  return part.tur === KABLO_TURU;
}

/** Kullanıcı adı elle değiştirmediyse önerilen adı üretir. */
export function onerilenKabloAdi(onEk: string, metre: number | null): string {
  if (metre === null || !Number.isFinite(metre) || metre <= 0) return '';
  const on = (onEk || '').trim();
  return on ? `${on} kablo ${metre} metre` : `Kablo ${metre} metre`;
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
