/**
 * EWatt seri numarası standardı.
 *
 * Yeni format: EWA-000123 (EWA- + 6 haneli, sıfır dolgulu global sıra).
 * Eski uzun seriler (ör. EWA-PT-2611-0001) olduğu gibi korunur; aramalarda
 * normalleştirilerek bozulmazlar.
 */

export const EWATT_SERIAL_PREFIX = 'EWA-';
export const EWATT_SERIAL_SEQUENCE_DIGITS = 6;
export const EWATT_SERIAL_PATTERN = /^EWA-\d{6}$/;

/** Sıra numarasını standart 10 karakterlik formata çevirir. */
export function formatEwattSerial(sequence: number | string): string {
  const digits =
    typeof sequence === 'number'
      ? String(Math.floor(sequence))
      : String(sequence ?? '').replace(/\D/g, '');
  const value = Number.parseInt(digits, 10);
  if (!Number.isFinite(value) || value < 1) return '';
  return `${EWATT_SERIAL_PREFIX}${String(value).padStart(EWATT_SERIAL_SEQUENCE_DIGITS, '0')}`;
}

/**
 * Kullanıcı/okuyucu girdisini standart forma getirir.
 * Yeni formatı tanımazsa (eski seriler) değeri değiştirmeden döndürür.
 */
export function normalizeEwattSerial(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';

  const compact = raw.replace(/\s+/g, '').toUpperCase();
  const match = compact.match(/^EWA-?0*(\d{1,6})$/);
  return match ? formatEwattSerial(match[1]) : raw;
}

/** Değer yeni EWA-000123 standardında mı? */
export function isEwattSerial(value: unknown): boolean {
  return EWATT_SERIAL_PATTERN.test(normalizeEwattSerial(value));
}

/** Eski uzun seri numarası mı? (geriye dönük uyumluluk kontrolleri için) */
export function isLegacyEwattSerial(value: unknown): boolean {
  const raw = String(value ?? '').trim();
  return /^EWA-/i.test(raw) && !isEwattSerial(raw);
}

/**
 * Sorgularda kullanılacak adaylar: standart form, ham girdi ve büyük harfli hâli.
 * Eski seriler ham hâliyle birebir aranır; sıralı yeni form ilk sırada gelir.
 */
export function serialLookupCandidates(value: unknown): string[] {
  const raw = String(value ?? '').trim();
  if (!raw) return [];
  return Array.from(
    new Set([normalizeEwattSerial(raw), raw, raw.toUpperCase()].filter(Boolean))
  );
}
