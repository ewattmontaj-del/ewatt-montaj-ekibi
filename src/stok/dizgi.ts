// Kart Dizgi sürecinin istemci tarafındaki ortak tanımları.
// Aşama sırası ve kilit kurallarının KESİN kaynağı Supabase RPC'leridir
// (bkz. supabase/stok_schema_v17_kart_dizgi.sql). Buradaki sıra yalnızca
// ekranların doğru butonu göstermesi içindir.

import { DizgiDurumu } from './types';

export const DIZGI_FASON_VARSAYILAN = 'DIP Dizgi';
export const DIZGI_ALICI_BIRIM = 'EWatt Şarj Montaj Ekibi';

/** Yerel geliştirmede üretilen linklerin WhatsApp'ta tıklanabilir olması için gerçek canlı site. */
export const DIZGI_CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.netlify.app';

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

/** .env içindeki henüz doldurulmamış örnek değer. Link üretiminde yok sayılır. */
const DIZGI_URL_PLACEHOLDER = 'CANLI_SITE_URL_BURAYA';

/** localhost, 127.0.0.1 ve 192.168.x.x gibi yerel ağ adresleri. */
function dizgiYerelHostMi(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname.endsWith('.local') ||
    /^192\.168\./.test(hostname) ||
    /^10\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  );
}

/**
 * WhatsApp'ta her zaman tıklanabilir mavi link üretmek için kullanılacak taban.
 * 1) VITE_PUBLIC_SITE_URL gerçek bir adres ise o kullanılır (yerel ağda da).
 * 2) Canlı sitede açılışta mevcut window.location.origin korunur.
 * 3) Yerel/yerel ağ açılışta ve .env placeholder ise bilinen canlı adres kullanılır.
 */
export function dizgiSiteBaseUrl(): string {
  const envDegeri = String(import.meta.env.VITE_PUBLIC_SITE_URL || '').trim();
  const envGecerli =
    envDegeri && envDegeri.toUpperCase() !== DIZGI_URL_PLACEHOLDER.toUpperCase();

  if (envGecerli) {
    const withProtocol = /^https?:\/\//i.test(envDegeri) ? envDegeri : `https://${envDegeri}`;
    return withProtocol.replace(/\/+$/, '');
  }

  const origin = window.location.origin.replace(/\/+$/, '');
  if (dizgiYerelHostMi(window.location.hostname)) {
    return DIZGI_CANLI_SITE_URL;
  }
  return origin;
}

/** Eski kayıtlardaki fason adı arayüzde yeni birim adı olarak gösterilir. */
export function dizgiFirmaAdi(value?: string | null): string {
  const ad = String(value || '').trim();
  if (!ad || ad.toLocaleLowerCase('tr-TR') === 'aktif ses') {
    return DIZGI_FASON_VARSAYILAN;
  }
  return ad;
}

/** Dışarıya verilen TEK ortak takip linki (her zaman canlı site üzerinden). */
export function dizgiTakipUrl(token: string): string {
  return `${dizgiSiteBaseUrl()}/?dizgi=${encodeURIComponent(token)}`;
}

/** Mevcut aşamada dış linkten yapılabilecek tek ileri hareket. */
export function dizgiSonrakiAdim(
  durum: string
): { durum: DizgiDurumu; label: string } | null {
  const index = dizgiAsamaSirasi(durum);
  if (index < 0 || dizgiSaltOkunurMu(durum)) return null;
  return DIZGI_ASAMALAR[index + 1] || null;
}
