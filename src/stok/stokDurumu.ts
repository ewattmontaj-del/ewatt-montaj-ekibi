import { DEVICE_STATUS_LABELS } from './types';

/** Ham stok durum anahtarlarını kullanıcı dostu Türkçe etiketlere çevirir. */
export const STOK_DURUMU_ETIKETLERI: Record<string, string> = {
  ...DEVICE_STATUS_LABELS,
  hazir_stok: 'Hazır Stokta',
  musteride: 'Müşteride',
  serviste: 'Serviste',
  uretimde: 'Üretimde',
  kargoda: 'Kargoda',
  teslim_edildi: 'Teslim Edildi',
  duzeltildi: 'Düzeltilmiş',
  hurda: 'Hurda',
  kayip: 'Kayıp',
};

export function formatStokDurumu(value: string | null | undefined): string {
  if (!value?.trim()) return '—';
  const anahtar = value.trim().toLocaleLowerCase('tr-TR');
  const etiket = STOK_DURUMU_ETIKETLERI[anahtar];
  if (etiket) return etiket;
  // Bilinmeyen snake_case anahtarlar da kullanıcıya ham görünmesin.
  return anahtar
    .split('_')
    .filter(Boolean)
    .map((kelime) => kelime.charAt(0).toLocaleUpperCase('tr-TR') + kelime.slice(1))
    .join(' ');
}
