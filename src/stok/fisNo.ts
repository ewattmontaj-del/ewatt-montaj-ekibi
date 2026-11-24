/**
 * EWatt fiş numarası yardımcıları.
 *
 * Yeni format: FIS-000058 (FIS- + 6 haneli global sıra).
 * Eski FIS-2026-000058 kayıtları değiştirilmez; okunur ve aranır.
 */

export const EWATT_FIS_PREFIX = 'FIS-';
export const EWATT_FIS_SEQUENCE_DIGITS = 6;

/** Yeni standart: FIS- + 6 haneli sıfır dolgulu sıra. */
export const EWATT_FIS_PATTERN = /^FIS-[0-9]{6}$/;
/** Geçmiş yıllı format: FIS-YYYY-###### (olduğu gibi korunur). */
export const LEGACY_FIS_PATTERN = /^FIS-[0-9]{4}-[0-9]{6}$/;

function upper(value: string): string {
  return value.toLocaleUpperCase('tr-TR');
}

/** Sıra numarasından yeni standart fiş numarası üretir. */
export function formatFisNo(sequence: number | string): string {
  const raw = String(sequence ?? '').trim();
  const buyuk = upper(raw);
  if (EWATT_FIS_PATTERN.test(buyuk)) return buyuk;

  const digits = /^\d+$/.test(raw) ? raw.replace(/^0+(?=\d)/, '') : '';
  if (!digits) return raw;
  return `${EWATT_FIS_PREFIX}${digits.padStart(EWATT_FIS_SEQUENCE_DIGITS, '0')}`;
}

/**
 * Görüntülenen / aranan fiş numarasını normalize eder.
 * Yeni standardı korur; FIS-YYYY- ile başlayan eski kayıtları ASLA değiştirmez.
 */
export function normalizeFisNo(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const buyuk = upper(raw);

  if (EWATT_FIS_PATTERN.test(buyuk)) return buyuk;
  // Yıllı eski format her haliyle birebir korunur (aramada da aynı metin kullanılır).
  if (/^FIS-[0-9]{4}-/.test(buyuk)) return raw;

  // FIS-58 / fis-000058 gibi girdiler yeni standarda çevrilir.
  const kisa = /^FIS[\s_-]*([0-9]{1,6})$/i.exec(raw);
  if (kisa) return formatFisNo(kisa[1]);

  return raw;
}

export function isEwattFisNo(value: unknown): boolean {
  const no = normalizeFisNo(value);
  return !!no && EWATT_FIS_PATTERN.test(no);
}

export function isLegacyFisNo(value: unknown): boolean {
  const no = normalizeFisNo(value);
  return !!no && LEGACY_FIS_PATTERN.test(no);
}

/**
 * RPC'den dönen YENİ fiş numarasını doğrular.
 * Eski format dönerse veritabanı fonksiyonunun güncellenmesi gerektiğini bildirir.
 */
export function parseGeneratedFisNo(value: unknown): string {
  const no = normalizeFisNo(value);
  if (!no) throw new Error('Fiş numarası üretilemedi (boş sonuç).');
  if (EWATT_FIS_PATTERN.test(no)) return no;
  if (/^FIS-[0-9]{4}-/.test(upper(no))) {
    throw new Error(
      'Fiş numarası FIS-000058 standardında değil. Supabase SQL Editor üzerinde supabase/stok_schema_v14_fis_no.sql dosyasını çalıştırın.'
    );
  }
  throw new Error('Fiş numarası FIS-000058 standardında değil.');
}
