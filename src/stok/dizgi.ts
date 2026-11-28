// Kart Dizgi sürecinin istemci tarafındaki ortak tanımları.
// Aşama sırası ve kilit kurallarının KESİN kaynağı Supabase RPC'leridir
// (bkz. supabase/stok_schema_v17_kart_dizgi.sql). Buradaki sıra yalnızca
// ekranların doğru butonu göstermesi içindir.

import { parcaGorunenAd, parcaKodu } from './parcaKodu';
import { DizgiDurumu, partTypeLabel } from './types';

export const DIZGI_FASON_VARSAYILAN = 'DIP Dizgi';
export const DIZGI_ALICI_BIRIM = 'EWatt Şarj Montaj Ekibi';

/**
 * Dizgi iş paketine giren ürünler: PCB / elektronik kart, LED, ekran ve modül.
 * Kablo, kasa, kutu, vida, etiket, ambalaj, soket ve koli gibi mekanik/aksesuar
 * kalemleri ad, kod veya kategori (tür) üzerinden dışarıda bırakırız.
 */
const DIZGI_URUN_ANAHTARLARI = [
  'pcb',
  'kart',
  'led',
  'ekran',
  'display',
  'lcd',
  'oled',
  'modul',
];
const DIZGI_HARIC_ANAHTARLAR = [
  'kablo',
  'kasa',
  'kutu',
  'vida',
  'etiket',
  'ambalaj',
  'soket',
  'koli',
];

function dizgiAramaMetni(deger: unknown): string {
  return String(deger ?? '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface DizgiUrunGirdisi {
  ad?: string | null;
  kod?: string | null;
  tur?: string | null;
}

/** Ürün adı / kodu / kategorisine göre dizgiye uygunluk kararı. */
export function dizgiUrunuMu(part: DizgiUrunGirdisi | null | undefined): boolean {
  if (!part) return false;
  const metin = [
    part.ad,
    part.kod,
    part.tur,
    part.tur ? partTypeLabel(part.tur) : '',
  ]
    .map(dizgiAramaMetni)
    .filter(Boolean)
    .join(' ');

  if (DIZGI_HARIC_ANAHTARLAR.some((anahtar) => metin.includes(anahtar))) {
    return false;
  }
  return DIZGI_URUN_ANAHTARLARI.some((anahtar) => metin.includes(anahtar));
}

/** Seçim listesinde kod ve adı birlikte, net biçimde gösterir. */
export function dizgiUrunEtiketi(part: DizgiUrunGirdisi & { ad: string }): string {
  const ad = parcaGorunenAd(part) || part.ad || 'Ürün';
  const kod = parcaKodu(part);
  return kod ? `Kod: ${kod} · Ad: ${ad}` : `Ad: ${ad}`;
}

/** Yerel geliştirmede üretilen linklerin WhatsApp'ta tıklanabilir olması için gerçek canlı site. */
export const DIZGI_CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';

export const DIZGI_ASAMALAR: { durum: DizgiDurumu; label: string }[] = [
  { durum: 'gonderildi', label: 'Dizgi Sürecine Gönderildi' },
  { durum: 'smd_teslim_alindi', label: 'Kartlar Teslim Alındı' },
  { durum: 'smd_diziliyor', label: 'SMD Diziliyor' },
  { durum: 'dip_devredildi', label: 'DIP Dizgiye Devredildi' },
  { durum: 'dip_diziliyor', label: 'DIP Diziliyor' },
  { durum: 'ewatt_devredildi', label: 'EWatt Şarj Montaj Ekibine Devredildi' },
  { durum: 'stok_onaylandi', label: 'Kalite Kontrol Onaylandı — Stoğa Alındı' },
  // Terminal: SMD bitti, adet DIP ara stoğa alındı. Yeni bir DIP paketi açılır.
  { durum: 'smd_ara_stokta', label: 'SMD Tamamlandı — DIP Ara Stoğa Alındı' },
];

/** Atölye portalında (PIN olmadan) gösterilecek aktif iş paketi durumları. */
export const DIZGI_PORTAL_AKTIF_DURUMLAR: DizgiDurumu[] = [
  'gonderildi',
  'smd_teslim_alindi',
  'smd_diziliyor',
  'dip_devredildi',
  'dip_diziliyor',
];

export function dizgiPortalAktifMi(durum: string | null | undefined): boolean {
  return DIZGI_PORTAL_AKTIF_DURUMLAR.includes(durum as DizgiDurumu);
}

/** Dizgi Atölyesi ekranının açıldığı ana EWATT uygulaması (tek PWA kimliği). */
export function dizgiPortalUrl(): string {
  return `${dizgiSiteBaseUrl()}/`;
}

export const dizgiDurumLabel = (durum: string): string =>
  DIZGI_ASAMALAR.find((a) => a.durum === durum)?.label || durum || '—';

export function dizgiAsamaSirasi(durum: string): number {
  const index = DIZGI_ASAMALAR.findIndex((a) => a.durum === durum);
  return index < 0 ? -1 : index;
}

/** Özet kartlarının girdisi: yönetim emirleri ve portal beslemesi aynı biçime sokulur. */
export interface DizgiOzetGirdi {
  adet: number;
  durum?: string | null;
  kayit_turu?: string | null;
  saglam_adet?: number | null;
}

export interface DizgiOzet {
  /** SMD'si bitmiş, DIP dizgisini bekleyen net adet. */
  araStoktaBekleyen: number;
  /** Şu an SMD hattında olan adet. */
  smdAktif: number;
  /** DIP tamamlanıp EWatt KK onayını bekleyen adet. */
  kkBekleyen: number;
  /** KK bekleme kartının alt bilgisi: aktif DIP'teki adet. */
  aktifDip: number;
  /** KK'den geçip ana stoğa giren net (sağlam) adet. */
  tamamlanan: number;
}

/**
 * Net üretim özeti — tek hesaplama kaynağı.
 *
 * `smd_ara_stokta` paketlerinin adedi ara stok satırında da bulunur; çift
 * sayılmaması için burada yalnızca ara stok satırı hesaba katılır. Tamamlanan
 * adet, QC sonrası gerçekten stoğa giren `saglam_adet` kadardır (eski
 * kayıtlarda alan boşsa parti adedi kullanılır).
 */
export function dizgiOzetHesapla(kayitlar: DizgiOzetGirdi[]): DizgiOzet {
  const toplam = (list: DizgiOzetGirdi[]) =>
    list.reduce((sum, kayit) => sum + Math.max(0, Math.trunc(Number(kayit.adet) || 0)), 0);

  const araStok = kayitlar.filter((k) => k.kayit_turu === 'ara_stok');
  const paketler = kayitlar.filter((k) => k.kayit_turu !== 'ara_stok');
  const smdDurumlari = ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'];
  const dipDurumlari = ['dip_devredildi', 'dip_diziliyor'];

  return {
    araStoktaBekleyen: toplam(araStok),
    smdAktif: toplam(paketler.filter((k) => smdDurumlari.includes(k.durum || ''))),
    kkBekleyen: toplam(paketler.filter((k) => k.durum === 'ewatt_devredildi')),
    aktifDip: toplam(paketler.filter((k) => dipDurumlari.includes(k.durum || ''))),
    tamamlanan: paketler
      .filter((k) => k.durum === 'stok_onaylandi')
      .reduce((sum, k) => {
        const net = k.saglam_adet === null || k.saglam_adet === undefined
          ? Number(k.adet) || 0
          : Number(k.saglam_adet) || 0;
        return sum + Math.max(0, Math.trunc(net));
      }, 0),
  };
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

/** Eski kayıtlardaki dizgi birimi adı arayüzde standart adla gösterilir. */
export function dizgiFirmaAdi(value?: string | null): string {
  const ad = String(value || '').trim();
  const anahtar = ad.toLocaleLowerCase('tr-TR');
  if (!ad || anahtar === 'aktif ses') {
    return DIZGI_FASON_VARSAYILAN;
  }
  if (anahtar === 'fason' || anahtar === 'dizgi süreci') {
    return 'Dizgi Süreci';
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
