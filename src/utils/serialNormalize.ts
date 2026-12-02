/**
 * Barkod okuyucular US klavye düzeninde tire (`-`) yerine yıldız (`*`) basabilir.
 * Bu yardımcı, okutulan/yazılan seri numarasını anında standart biçime getirir.
 */

const YILDIZ = /\*/g;

/**
 * Seri no / barkod girişini düzeltir.
 * - Tüm `*` karakterlerini `-` yapar.
 * - Boşlukları temizler.
 * - Büyük harfe dönüştürür.
 *
 * Örnek: `EWA*000005` → `EWA-000005`
 * Örnek: `EWA*PT*22E*2611*0015` → `EWA-PT-22E-2611-0015`
 */
export function normalizeSerialText(value: unknown): string {
  return String(value ?? '')
    .replace(YILDIZ, '-')
    .replace(/\s+/g, '')
    .toLocaleUpperCase('tr-TR');
}

/**
 * Arama kutuları için seri no normalizasyonu.
 * `*` → `-` ve büyük harfe çevirir; müşteri/cihaz adı gibi çok kelimeli aramalar
 * bozulmasın diye aradaki boşlukları korur.
 */
export function normalizeSerialSearch(value: unknown): string {
  return String(value ?? '')
    .replace(YILDIZ, '-')
    .toLocaleUpperCase('tr-TR');
}
