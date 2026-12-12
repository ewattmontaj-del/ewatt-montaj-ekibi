// Parça alternatifi yardımcıları.
// Bir parçanın stoğu bittiğinde veya kritik seviyeye indiğinde, aynı tür ve
// birimdeki sağlıklı stoklu parçaları önerir. Veritabanında ek kolon tutulmaz.

import { StokPart } from './types';

/** Parçanın stoğu bitti mi veya kritik eşik seviyesine indi mi? */
export function stokKritikMi(part: StokPart): boolean {
  return part.stok <= 0 || part.stok <= part.kritik_esik;
}

/**
 * Hedef parça için kullanılabilir alternatifleri döndürür.
 * Aynı tür + aynı birim, aktif ve stoğu hem 0'dan hem kritik eşiğinden
 * yüksek olan parçalar en yüksek stoktan aşağıya sıralanır.
 */
export function alternatifParcalar(
  parts: StokPart[],
  hedef: StokPart,
  limit = 2
): StokPart[] {
  return parts
    .filter(
      (part) =>
        part.id !== hedef.id &&
        part.aktif &&
        part.tur === hedef.tur &&
        part.birim === hedef.birim &&
        part.stok > 0 &&
        part.stok > part.kritik_esik
    )
    .sort((a, b) => b.stok - a.stok || a.ad.localeCompare(b.ad, 'tr'))
    .slice(0, Math.max(0, limit));
}
