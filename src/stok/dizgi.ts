// Kart Dizgi sürecinin istemci tarafındaki ortak tanımları.
// Aşama sırası ve kilit kurallarının KESİN kaynağı Supabase RPC'leridir
// (bkz. supabase/stok_schema_v17_kart_dizgi.sql). Buradaki sıra yalnızca
// ekranların doğru butonu göstermesi içindir.

import { DizgiDurumu } from './types';

export const DIZGI_FASON_VARSAYILAN = 'DIP Dizgi';
export const DIZGI_ALICI_BIRIM = 'EWatt Şarj Montaj Ekibi';

export const DIZGI_ASAMALAR: { durum: DizgiDurumu; label: string }[] = [
  { durum: 'gonderildi', label: 'Fasona Gönderildi' },
  { durum: 'smd_teslim_alindi', label: 'Kartlar Teslim Alındı' },
  { durum: 'smd_diziliyor', label: 'SMD Diziliyor' },
  { durum: 'dip_devredildi', label: 'DIP Dizgiye Devredildi' },
  { durum: 'dip_diziliyor', label: 'DIP Diziliyor' },
  { durum: 'ewatt_devredildi', label: 'EWatt Şarj Montaj Ekibine Devredildi' },
  { durum: 'stok_onaylandi', label: 'Kalite Kontrol Onaylandı — Stoğa Alındı' },
];

export const dizgiDurumLabel = (durum: string): string =>
  DIZGI_ASAMALAR.find((a) => a.durum === durum)?.label || durum || '—';

export function dizgiAsamaSirasi(durum: string): number {
  const index = DIZGI_ASAMALAR.findIndex((a) => a.durum === durum);
  return index < 0 ? -1 : index;
}

/** EWatt'a devredilen ve QC onaylanan işler dış linkten değiştirilemez. */
export const dizgiSaltOkunurMu = (durum: string): boolean =>
  dizgiAsamaSirasi(durum) >= dizgiAsamaSirasi('ewatt_devredildi');

/** Dışarıya verilen TEK ortak takip linki. */
export function dizgiTakipUrl(token: string): string {
  const origin = window.location.origin;
  const pathname = window.location.pathname;
  return `${origin}${pathname}?dizgi=${encodeURIComponent(token)}`;
}

/** Mevcut aşamada dış linkten yapılabilecek tek ileri hareket. */
export function dizgiSonrakiAdim(
  durum: string
): { durum: DizgiDurumu; label: string } | null {
  const index = dizgiAsamaSirasi(durum);
  if (index < 0 || dizgiSaltOkunurMu(durum)) return null;
  return DIZGI_ASAMALAR[index + 1] || null;
}
