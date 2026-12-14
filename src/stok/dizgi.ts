// Kart Dizgi sürecinin istemci tarafındaki ortak tanımları.
// Aşama sırası ve kilit kurallarının KESİN kaynağı Supabase RPC'leridir
// (bkz. supabase/stok_schema_v17_kart_dizgi.sql). Buradaki sıra yalnızca
// ekranların doğru butonu göstermesi içindir.

import { parcaGorunenAd, parcaKodu } from './parcaKodu';
import { formatDateTime } from './ui';
import {
  DizgiAraStokBakiyesi,
  DizgiAraStokHareketi,
  DizgiDipAktarimi,
  DizgiDurumu,
  DizgiGecmisAdimi,
  DizgiHareketKaydi,
  DizgiRaporSatiri,
  partTypeLabel,
} from './types';

export const DIZGI_FASON_VARSAYILAN = 'DIP Dizgi';
export const DIZGI_ALICI_BIRIM = 'EWatt Şarj Montaj Ekibi';

/**
 * Üretim talebi seçimine yalnızca 4 kart grubu girer: PCB, Ekran, LED, RFID.
 * Cihaz, reçete, kablo, kasa, aksesuar ve diğer kalemler ad, kod veya
 * kategori (tür) üzerinden kesinlikle dışarıda bırakılır.
 */
const DIZGI_URUN_KATEGORILERI = [
  ['pcb', 'anakart', 'ana kart', 'devre'],
  ['ekran', 'display', 'lcd', 'oled'],
  ['led'],
  ['rfid'],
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
  'cihaz',
  'recete',
  'aksesuar',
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
  return DIZGI_URUN_KATEGORILERI.some((anahtarlar) =>
    anahtarlar.some((anahtar) => metin.includes(anahtar))
  );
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
  // Tek akış: SMD bitti, adet DIP ara stoğa alındı. Aynı kayıt "DIP Dizgiyi
  // Başlat" adımıyla DIP aşamasına devam eder; yeni takip numarası açılmaz.
  { durum: 'smd_ara_stokta', label: 'DIP Ara Stokta — DIP Dizgi Bekliyor' },
  { durum: 'dip_devredildi', label: 'DIP Dizgiye Devredildi' },
  { durum: 'dip_diziliyor', label: 'DIP Diziliyor' },
  { durum: 'ewatt_devredildi', label: 'EWatt Şarj Montaj Ekibine Devredildi' },
  { durum: 'stok_onaylandi', label: 'Kalite Kontrol Onaylandı — Stoğa Alındı' },
];

/** Atölye portalında (PIN olmadan) gösterilecek aktif iş paketi durumları. */
export const DIZGI_PORTAL_AKTIF_DURUMLAR: DizgiDurumu[] = [
  'gonderildi',
  'smd_teslim_alindi',
  'smd_diziliyor',
  'smd_ara_stokta',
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
  /** v33: DIP aktarımları; varsa özet aktarım bazlı hesaplanır. */
  dip_aktarilan_adet?: number | null;
  dip_aktarimlari?: DizgiDipAktarimi[] | null;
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

const dizgiAktarimListesi = (
  kayit: Pick<DizgiOzetGirdi, 'dip_aktarimlari'>
): DizgiDipAktarimi[] =>
  Array.isArray(kayit.dip_aktarimlari) ? kayit.dip_aktarimlari : [];

const dizgiAktarimAdedi = (aktarim: DizgiDipAktarimi): number =>
  Math.max(0, Math.trunc(Number(aktarim.adet) || 0));

/**
 * Net üretim özeti — tek hesaplama kaynağı.
 *
 * `smd_ara_stokta` paketlerinin adedi ara stok satırında da bulunur; çift
 * sayılmaması için burada yalnızca ara stok satırı hesaba katılır. v33 ile DIP
 * ve KK adetleri paket `adet`i yerine bağımsız aktarımlardan sayılır; böylece
 * kısmi aktarımlarda adet çift sayılmaz. Aktarımı olmayan eski kayıtlar için
 * paket durumu ve `saglam_adet` üzerinden geriye dönük hesap korunur.
 */
export function dizgiOzetHesapla(kayitlar: DizgiOzetGirdi[]): DizgiOzet {
  const toplam = (list: DizgiOzetGirdi[]) =>
    list.reduce((sum, kayit) => sum + Math.max(0, Math.trunc(Number(kayit.adet) || 0)), 0);

  const araStok = kayitlar.filter((k) => k.kayit_turu === 'ara_stok');
  const paketler = kayitlar.filter((k) => k.kayit_turu !== 'ara_stok');
  const smdDurumlari = ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'];
  const dipDurumlari = ['dip_devredildi', 'dip_diziliyor'];

  let kkBekleyen = 0;
  let aktifDip = 0;
  let tamamlanan = 0;

  paketler.forEach((kayit) => {
    const aktarimlar = dizgiAktarimListesi(kayit);
    if (aktarimlar.length === 0) {
      // v33 öncesi / aktarımsız kayıtlar: paket durumundan geriye dönük hesap.
      if (kayit.durum === 'ewatt_devredildi') kkBekleyen += toplam([kayit]);
      if (dipDurumlari.includes(kayit.durum || '')) aktifDip += toplam([kayit]);
      if (kayit.durum === 'stok_onaylandi') {
        const net =
          kayit.saglam_adet === null || kayit.saglam_adet === undefined
            ? Number(kayit.adet) || 0
            : Number(kayit.saglam_adet) || 0;
        tamamlanan += Math.max(0, Math.trunc(net));
      }
      return;
    }

    aktarimlar.forEach((aktarim) => {
      const adet = dizgiAktarimAdedi(aktarim);
      if (aktarim.durum === 'ewatt_devredildi') kkBekleyen += adet;
      if (aktarim.durum === 'dip_devredildi' || aktarim.durum === 'dip_diziliyor') {
        aktifDip += adet;
      }
      if (aktarim.durum === 'kk_tamamlandi') {
        const kabul =
          aktarim.kk_kabul_adet === null || aktarim.kk_kabul_adet === undefined
            ? adet
            : Number(aktarim.kk_kabul_adet) || 0;
        tamamlanan += Math.max(0, Math.trunc(kabul));
      }
    });
  });

  return {
    araStoktaBekleyen: toplam(araStok),
    smdAktif: toplam(paketler.filter((k) => smdDurumlari.includes(k.durum || ''))),
    kkBekleyen,
    aktifDip,
    tamamlanan,
  };
}

/** EWatt'a devredilen ve QC onaylanan işler dış linkten değiştirilemez. */
export const dizgiSaltOkunurMu = (durum: string): boolean =>
  dizgiAsamaSirasi(durum) >= dizgiAsamaSirasi('ewatt_devredildi');

/* ------------------------------------------------------------------ */
/* v33: DIP aktarımları — her aktarım kendi DIP/KK durumunu taşır.      */
/* ------------------------------------------------------------------ */

export const DIZGI_AKTARIM_DURUM_LABEL: Record<string, string> = {
  dip_devredildi: 'DIP Teslim Bekliyor',
  dip_diziliyor: 'DIP Diziliyor',
  ewatt_devredildi: 'KK Bekliyor',
  kk_tamamlandi: 'KK Tamamlandı',
};

export function dizgiAktarimDurumLabel(durum: string | null | undefined): string {
  const anahtar = String(durum || '').trim();
  return DIZGI_AKTARIM_DURUM_LABEL[anahtar] || anahtar || '—';
}

/** Paket + aktarım bilgisinden türetilen DIP ilerleme özeti. */
export interface DizgiAktarimOzeti {
  aktarimlar: DizgiDipAktarimi[];
  /** DIP dizgiye aktarılmış toplam adet (ana `adet` değişmez). */
  toplamAktarilan: number;
  /** Henüz aktarılmamış kalan adet. */
  kalan: number;
  /** Başlatılmayı bekleyen ilk aktarım (dip_devredildi). */
  bekleyen: DizgiDipAktarimi | null;
  /** Devam eden ilk aktarım (dip_diziliyor). */
  dizilen: DizgiDipAktarimi | null;
  /** KK onayı bekleyen aktarımlar. */
  kkBekleyen: DizgiDipAktarimi[];
  /** KK'si tamamlanmış aktarımlar. */
  kkTamamlanan: DizgiDipAktarimi[];
  /** KK'den kabul edilen toplam adet. */
  kkKabul: number;
  /** KK'den red edilen toplam adet. */
  kkRed: number;
  /** Hiç aktarım yok mu? (v33 öncesi kayıt) */
  aktarimsiz: boolean;
}

export interface DizgiAktarimGirdisi {
  adet: number;
  durum?: string | null;
  dip_aktarilan_adet?: number | null;
  dip_aktarimlari?: DizgiDipAktarimi[] | null;
}

export function dizgiAktarimOzeti(kayit: DizgiAktarimGirdisi): DizgiAktarimOzeti {
  const aktarimlar = (Array.isArray(kayit.dip_aktarimlari) ? kayit.dip_aktarimlari : [])
    .slice()
    .sort((a, b) => Math.trunc(Number(a.no) || 0) - Math.trunc(Number(b.no) || 0));
  const toplamAktarilan = Math.max(
    0,
    Math.trunc(Number(kayit.dip_aktarilan_adet ?? 0)) || 0,
    aktarimlar.reduce((sum, a) => sum + dizgiAktarimAdedi(a), 0)
  );
  const kalan = Math.max(0, Math.trunc(Number(kayit.adet) || 0) - toplamAktarilan);
  const kkTamamlanan = aktarimlar.filter((a) => a.durum === 'kk_tamamlandi');

  return {
    aktarimlar,
    toplamAktarilan,
    kalan,
    bekleyen: aktarimlar.find((a) => a.durum === 'dip_devredildi') || null,
    dizilen: aktarimlar.find((a) => a.durum === 'dip_diziliyor') || null,
    kkBekleyen: aktarimlar.filter((a) => a.durum === 'ewatt_devredildi'),
    kkTamamlanan,
    kkKabul: kkTamamlanan.reduce(
      (sum, a) => sum + Math.max(0, Math.trunc(Number(a.kk_kabul_adet) || 0)),
      0
    ),
    kkRed: kkTamamlanan.reduce(
      (sum, a) => sum + Math.max(0, Math.trunc(Number(a.kk_red_adet) || 0)),
      0
    ),
    aktarimsiz: aktarimlar.length === 0,
  };
}

/** DIP aşamasındaki tek ileri hareket: yeni aktarım / başlat / bitir. */
export interface DizgiAktarimAdimi {
  tur: 'yeni' | 'baslat' | 'bitir';
  durum: DizgiDurumu;
  /** Mevcut bir aktarımı ilerletiyorsa sıra numarası. */
  aktarimNo?: number;
  /** Yeni aktarımda seçilebilecek en fazla adet. */
  maxAdet?: number;
  /** Aktarımın adedi (başlat/bitir). */
  adet?: number;
  label: string;
}

/**
 * v33 DIP akışında sıradaki tek adımı döner. `smd_ara_stokta` pakette yeni
 * aktarım açılır; bekleyen aktarım başlatılır; dizilen aktarım bitirilir;
 * tüm aktarımlar bitmişse kalan adet için yeni aktarım açılabilir.
 */
export function dizgiAktarimSonrakiAdim(
  kayit: DizgiAktarimGirdisi
): DizgiAktarimAdimi | null {
  const durum = String(kayit.durum || '');
  if (durum === 'smd_ara_stokta') {
    const kalan = Math.max(0, Math.trunc(Number(kayit.adet) || 0));
    if (kalan <= 0) return null;
    return {
      tur: 'yeni',
      durum: 'dip_devredildi',
      maxAdet: kalan,
      label: 'DIP Dizgiyi Başlat',
    };
  }

  if (durum !== 'dip_devredildi' && durum !== 'dip_diziliyor') return null;

  const ozet = dizgiAktarimOzeti(kayit);
  if (ozet.bekleyen) {
    return {
      tur: 'baslat',
      durum: 'dip_diziliyor',
      aktarimNo: Math.trunc(Number(ozet.bekleyen.no) || 0),
      adet: dizgiAktarimAdedi(ozet.bekleyen),
      label: 'DIP Paketi Teslim Al ve Dizgiyi Başlat',
    };
  }
  if (ozet.dizilen) {
    return {
      tur: 'bitir',
      durum: 'ewatt_devredildi',
      aktarimNo: Math.trunc(Number(ozet.dizilen.no) || 0),
      adet: dizgiAktarimAdedi(ozet.dizilen),
      label: 'DIP Tamamlandı → Kalite Kontrole Gönder',
    };
  }
  if (ozet.kalan > 0) {
    return {
      tur: 'yeni',
      durum: 'dip_devredildi',
      maxAdet: ozet.kalan,
      label: 'Kalan Adedi DIP Dizgiye Gönder',
    };
  }
  return null;
}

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

/** WhatsApp'ta paylaşılacak dizgi paket bilgileri. */
export interface DizgiWhatsappGirdi {
  takipNo: string;
  kartKodu?: string | null;
  /** Tam model ve kart ismi; liste/detay/link ile aynı kaynaktan gelir. */
  tamModelVeKartAdi: string;
  adet: number | string;
  /** Güncel aşamanın okunabilir etiketi. */
  guncelAsama: string;
  /** Paketin şifresiz dış takip linki. */
  takipLinki: string;
}

/**
 * Tek tıkla paylaşılan WhatsApp metni. Telefon numarası istemez; `wa.me`
 * bağlantısı yalnızca hazır metni açar.
 * Kurumsal şablon: "iş emri" kelimesi geçmez; kart kodu boşsa satır gizlenir.
 */
export function dizgiWhatsappMesaji(girdi: DizgiWhatsappGirdi): string {
  const kartKodu = (girdi.kartKodu || '').trim();
  const kartKoduSatiri = kartKodu && kartKodu !== '-' ? `• *Kart Kodu:* ${kartKodu}\n` : '';
  return [
    'Merhaba Değerli Üretim Ekibimiz,',
    '',
    '*EWATT | Kart Dizgi Üretim Talebi* kapsamında yeni bir üretim süreci başlatılmıştır. Detaylar aşağıda bilgilerinize sunulmuştur:',
    '',
    `• *Takip No:* ${girdi.takipNo}`,
    kartKoduSatiri.trimEnd(),
    `• *Model / Kart:* ${girdi.tamModelVeKartAdi} (*${girdi.adet} Adet*)`,
    `• *Güncel Aşama:* ${girdi.guncelAsama}`,
    '',
    'İlgili aşama tamamlandığında aşağıdaki bağlantı üzerinden süreci güncelleyebilirsiniz:',
    girdi.takipLinki,
    '',
    'İyi çalışmalar ve kolaylıklar dileriz.',
    '*EWATT | STK • MFG • SRV*',
  ]
    .filter((satir) => satir !== '')
    .join('\n');
}

/** Telefon numarası gerektirmeyen, tek tıkla açılan WhatsApp paylaşım adresi. */
export function dizgiWhatsappUrl(girdi: DizgiWhatsappGirdi): string {
  return `https://wa.me/?text=${encodeURIComponent(dizgiWhatsappMesaji(girdi))}`;
}

/**
 * Mevcut aşamada dış linkten yapılabilecek tek ileri hareket.
 *
 * Tek akışta `smd_ara_stokta` → `dip_devredildi` (DIP başlar) ve
 * `dip_devredildi` → `ewatt_devredildi` (DIP biter, KK'ya gider) şeklindedir.
 * `dip_diziliyor` eski kayıtlar için korunur; aynı sonraki adımı kullanır.
 */
export function dizgiSonrakiAdim(
  durum: string
): { durum: DizgiDurumu; label: string } | null {
  switch (durum) {
    case 'gonderildi':
      return { durum: 'smd_teslim_alindi', label: 'Kartlar Teslim Alındı' };
    case 'smd_teslim_alindi':
      return { durum: 'smd_diziliyor', label: 'SMD Diziliyor' };
    case 'smd_diziliyor':
      return { durum: 'smd_ara_stokta', label: 'SMD Tamamlandı → DIP Ara Stoğa Aktar' };
    case 'smd_ara_stokta':
      return { durum: 'dip_devredildi', label: 'DIP Dizgiyi Başlat' };
    case 'dip_devredildi':
    case 'dip_diziliyor':
      return { durum: 'ewatt_devredildi', label: 'DIP Tamamlandı → Kalite Kontrole Gönder' };
    default:
      return null;
  }
}

/**
 * Dış link ve atölye portalındaki ilerletme butonunun aşamaya özel etiketi.
 * Her aşama için tek ve net bir sonraki adım metni döndürür.
 */
export function dizgiAksiyonEtiketi(durum: string, varsayilan: string): string {
  switch (durum) {
    case 'gonderildi':
      return 'Kartları Teslim Al';
    case 'smd_teslim_alindi':
      return 'SMD Dizgiyi Başlat';
    case 'smd_diziliyor':
      return 'SMD Tamamlandı → DIP Ara Stoğa Aktar';
    case 'smd_ara_stokta':
      return 'DIP Dizgiyi Başlat';
    case 'dip_devredildi':
    case 'dip_diziliyor':
      return 'DIP Tamamlandı → Kalite Kontrole Gönder';
    default:
      return varsayilan;
  }
}

/* ------------------------------------------------------------------ */
/* Kart Dizgi yönetim paneli: filtre, geçmiş, rapor ve CSV yardımcıları   */
/* ------------------------------------------------------------------ */

export type DizgiBolum = 'genel' | 'smd' | 'dip' | 'ara' | 'kk' | 'hazir' | 'gecmis' | 'rapor';

export const DIZGI_BOLUMLER: { id: DizgiBolum; label: string }[] = [
  { id: 'genel', label: 'Genel Bakış' },
  { id: 'smd', label: 'SMD' },
  { id: 'dip', label: 'DIP' },
  { id: 'ara', label: 'Ara Stok' },
  { id: 'kk', label: 'Kalite Kontrol' },
  { id: 'hazir', label: 'Hazır Kart Stoku' },
  { id: 'gecmis', label: 'Üretim Geçmişi' },
  { id: 'rapor', label: 'Raporlama' },
];

const DIZGI_SMD_DURUMLARI = ['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'];
const DIZGI_DIP_DURUMLARI = ['dip_devredildi', 'dip_diziliyor'];

/** UI filtresi için paketin hangi hatta olduğunu döner. Sıra/kilit değiştirmez. */
export function dizgiBolumGrubu(durum: string | null | undefined): DizgiBolum {
  if (!durum) return 'genel';
  if (DIZGI_SMD_DURUMLARI.includes(durum)) return 'smd';
  if (DIZGI_DIP_DURUMLARI.includes(durum)) return 'dip';
  if (durum === 'smd_ara_stokta') return 'ara';
  if (durum === 'ewatt_devredildi' || durum === 'stok_onaylandi') return 'kk';
  return 'genel';
}

/** Rapor ve geçmiş için ortak kayıt şekli. */
export interface DizgiKayitGirdisi {
  id: string;
  takip_kodu?: string | null;
  part_id: string;
  part_ad: string;
  part_kod?: string | null;
  adet: number;
  durum?: string | null;
  saglam_adet?: number | null;
  hatali_adet?: number | null;
  kk_kabul_adet?: number | null;
  kk_red_adet?: number | null;
  kk_red_notu?: string | null;
  qc_yapan?: string | null;
  /** v33: Her DIP aktarımının bağımsız kaydı. */
  dip_aktarilan_adet?: number | null;
  dip_aktarimlari?: DizgiDipAktarimi[] | null;
  durum_gecmisi?: DizgiGecmisAdimi[] | null;
  created_at?: string | null;
  updated_at?: string | null;
  completed_at?: string | null;
}

const pozitifAdet = (deger: unknown): number =>
  Math.max(0, Math.trunc(Number(deger) || 0));

/** Tarih filtresi: bitiş günü dahil edilir. */
export function dizgiTarihAraliginda(
  tarih: string | null | undefined,
  baslangic: string,
  bitis: string
): boolean {
  if (!tarih) return !baslangic && !bitis;
  const zaman = new Date(tarih).getTime();
  if (!Number.isFinite(zaman)) return false;
  if (baslangic) {
    const bas = new Date(`${baslangic}T00:00:00`).getTime();
    if (Number.isFinite(bas) && zaman < bas) return false;
  }
  if (bitis) {
    const bit = new Date(`${bitis}T23:59:59.999`).getTime();
    if (Number.isFinite(bit) && zaman > bit) return false;
  }
  return true;
}

/**
 * Kart/model bazlı üretim raporu.
 * `smd_ara_stokta` kaydının adedi DIP ara stok satırında da bulunduğu için
 * talep/ham toplamlara tekrar eklenmez (çift sayım engellenir). Bu kayıt artık
 * terminal değildir; aynı takip numarasıyla DIP aşamasına devam eder.
 */
export function dizgiRaporHesapla(
  kayitlar: DizgiKayitGirdisi[],
  araStok: DizgiAraStokBakiyesi[]
): DizgiRaporSatiri[] {
  const satirlar = new Map<string, DizgiRaporSatiri>();
  const satirAl = (girdi: {
    part_id: string;
    part_ad?: string | null;
    part_kod?: string | null;
  }): DizgiRaporSatiri => {
    let satir = satirlar.get(girdi.part_id);
    if (!satir) {
      satir = {
        part_id: girdi.part_id,
        part_ad: girdi.part_ad || 'Parça',
        part_kod: girdi.part_kod || null,
        talep: 0,
        smd: 0,
        dip: 0,
        araStok: 0,
        kkBekleyen: 0,
        kabul: 0,
        red: 0,
        hazirStok: 0,
        tamamlanan: 0,
      };
      satirlar.set(girdi.part_id, satir);
    }
    if (!satir.part_ad || satir.part_ad === 'Parça') {
      satir.part_ad = girdi.part_ad || satir.part_ad;
    }
    if (!satir.part_kod && girdi.part_kod) satir.part_kod = girdi.part_kod;
    return satir;
  };

  kayitlar.forEach((kayit) => {
    if (!kayit.part_id) return;
    const aktarimlar = Array.isArray(kayit.dip_aktarimlari) ? kayit.dip_aktarimlari : [];
    // `smd_ara_stokta` paketinin adedi DIP ara stok satırında da bulunur; çift
    // sayılmaması için aktarımsız bu kayıt atlanır. Kısmi aktarım başlamış
    // paketlerde talep bir kez sayılır, DIP/KK adetleri aktarımlardan gelir.
    if (kayit.durum === 'smd_ara_stokta' && aktarimlar.length === 0) return;
    const satir = satirAl(kayit);
    const adet = pozitifAdet(kayit.adet);
    satir.talep += adet;

    if (DIZGI_SMD_DURUMLARI.includes(kayit.durum || '')) satir.smd += adet;

    if (aktarimlar.length > 0) {
      aktarimlar.forEach((aktarim) => {
        const aktarimAdedi = dizgiAktarimAdedi(aktarim);
        if (aktarim.durum === 'dip_devredildi' || aktarim.durum === 'dip_diziliyor') {
          satir.dip += aktarimAdedi;
        }
        if (aktarim.durum === 'ewatt_devredildi') satir.kkBekleyen += aktarimAdedi;
        if (aktarim.durum === 'kk_tamamlandi') {
          const kabul = pozitifAdet(
            aktarim.kk_kabul_adet === null || aktarim.kk_kabul_adet === undefined
              ? aktarimAdedi
              : aktarim.kk_kabul_adet
          );
          const red = pozitifAdet(aktarim.kk_red_adet);
          satir.kabul += kabul;
          satir.red += red;
          satir.hazirStok += kabul;
          satir.tamamlanan += kabul;
        }
      });
    } else {
      if (DIZGI_DIP_DURUMLARI.includes(kayit.durum || '')) satir.dip += adet;
      if (kayit.durum === 'ewatt_devredildi') satir.kkBekleyen += adet;

      if (kayit.durum === 'stok_onaylandi') {
        const kabul = pozitifAdet(kayit.kk_kabul_adet ?? kayit.saglam_adet ?? kayit.adet);
        const red = pozitifAdet(kayit.kk_red_adet ?? kayit.hatali_adet);
        satir.kabul += kabul;
        satir.red += red;
        satir.hazirStok += kabul;
        satir.tamamlanan += kabul;
      }
    }
  });

  araStok.forEach((row) => {
    if (!row.part_id) return;
    satirAl(row).araStok += pozitifAdet(row.adet);
  });

  return [...satirlar.values()].sort(
    (a, b) => a.part_ad.localeCompare(b.part_ad, 'tr') || (b.talep || 0) - (a.talep || 0)
  );
}

const ARA_STOK_NEDEN_LABEL: Record<string, string> = {
  smd_tamamlandi: 'SMD tamamlandı — ara stoğa alındı',
  dipye_gonderildi: 'Ara stoktan DIP dizgiye gönderildi',
  duzeltme: 'Ara stok düzeltmesi',
};

/** Paket adım geçmişi + ara stok hareketleri + KK sonucu tek listede. */
export function dizgiGecmisKayitlari(
  kayitlar: DizgiKayitGirdisi[],
  hareketler: DizgiAraStokHareketi[]
): DizgiHareketKaydi[] {
  const kayitlarList: DizgiHareketKaydi[] = [];

  kayitlar.forEach((kayit) => {
    const adimlar = Array.isArray(kayit.durum_gecmisi) ? kayit.durum_gecmisi : [];
    const aktarimlar = Array.isArray(kayit.dip_aktarimlari) ? kayit.dip_aktarimlari : [];
    const sonAsama = adimlar.length > 0 ? adimlar[adimlar.length - 1]?.asama : null;
    // v33: DIP aktarım adımları paket `adet`i yerine aktarımın kendi adedini
    // gösterir. SQL aynı transaction içinde `now()` yazdığı için zaman eşleşir.
    const aktarimAdetHaritasi = new Map<string, number>();
    aktarimlar.forEach((aktarim) => {
      const adet = dizgiAktarimAdedi(aktarim);
      [aktarim.zaman, aktarim.kk_zaman].forEach((zaman) => {
        if (zaman) aktarimAdetHaritasi.set(String(zaman), adet);
      });
    });
    const adimAdedi = (adim: DizgiGecmisAdimi, asama: string): number => {
      if (!DIZGI_DIP_DURUMLARI.includes(asama) && asama !== 'kk_tamamlandi') {
        return kayit.adet;
      }
      return aktarimAdetHaritasi.get(String(adim.zaman || '')) ?? kayit.adet;
    };

    adimlar.forEach((adim, index) => {
      kayitlarList.push({
        id: `${kayit.id}-${index}`,
        zaman: adim.zaman,
        takip_kodu: kayit.takip_kodu,
        part_ad: kayit.part_ad,
        part_kod: kayit.part_kod,
        asama: dizgiDurumLabel(adim.asama),
        not: adim.not,
        yapan: adim.yapan,
        adet: adimAdedi(adim, String(adim.asama || '')),
        kaynak: 'paket',
      });
    });

    // B2: durum_gecmisi son adımı zaten stok_onaylandi ise KK satırını tekrar
    // ekleme. v33'te KK adımı aktarım bazında durum_gecmisi'ne yazılır; ayrıca
    // paket toplamı eklenirse adet çift sayılır.
    if (kayit.durum === 'stok_onaylandi' && sonAsama !== 'stok_onaylandi' && aktarimlar.length === 0) {
      const kabul = pozitifAdet(kayit.kk_kabul_adet ?? kayit.saglam_adet ?? kayit.adet);
      const red = pozitifAdet(kayit.kk_red_adet ?? kayit.hatali_adet);
      kayitlarList.push({
        id: `${kayit.id}-kk`,
        zaman: kayit.completed_at || kayit.updated_at || kayit.created_at || new Date().toISOString(),
        takip_kodu: kayit.takip_kodu,
        part_ad: kayit.part_ad,
        part_kod: kayit.part_kod,
        asama: `Kalite Kontrol — ${kabul} kabul / ${red} red`,
        not: kayit.kk_red_notu || null,
        yapan: kayit.qc_yapan,
        adet: kabul,
        kaynak: 'kk',
      });
    }
  });

  hareketler.forEach((hareket) => {
    kayitlarList.push({
      id: hareket.id,
      zaman: hareket.created_at,
      takip_kodu: hareket.takip_kodu,
      part_ad: hareket.stok_parts?.ad || 'Parça',
      part_kod: hareket.stok_parts?.kod || null,
      asama: ARA_STOK_NEDEN_LABEL[hareket.neden] || hareket.neden,
      not: null,
      yapan: hareket.olusturan,
      adet: hareket.miktar,
      kaynak: 'ara_stok',
    });
  });

  const zamanMs = (deger: string | null | undefined): number => {
    const ms = new Date(deger || '').getTime();
    return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
  };
  return kayitlarList.sort((a, b) => {
    const fark = zamanMs(b.zaman) - zamanMs(a.zaman);
    if (fark !== 0) return fark;
    // B9: eş/bozuk zamanlarda deterministik sıralama.
    return a.id.localeCompare(b.id, 'tr');
  });
}

/** CSV hücresi: formül enjeksiyonu ve çift tırnak kaçışı uygular. */
function csvHucre(deger: unknown): string {
  let metin = String(deger ?? '').replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(metin)) metin = `'${metin}`;
  return `"${metin}"`;
}

function csvSatir(degerler: unknown[]): string {
  return degerler.map(csvHucre).join(';');
}

/** Excel (TR) için UTF-8 BOM ve noktalı virgül ayracı. */
export function dizgiRaporCsv(satirlar: DizgiRaporSatiri[]): string {
  const baslik = csvSatir([
    'Kart / Model',
    'Kod',
    'Talep',
    'SMD',
    'DIP',
    'Ara Stok',
    'KK Bekleyen',
    'Kabul',
    'Red',
    'Hazır Kart Stoğu',
    'Stoğa Alınan Net',
  ]);
  return `\uFEFF${[
    baslik,
    ...satirlar.map((s) =>
      csvSatir([
        s.part_ad,
        s.part_kod,
        s.talep,
        s.smd,
        s.dip,
        s.araStok,
        s.kkBekleyen,
        s.kabul,
        s.red,
        s.hazirStok,
        s.tamamlanan,
      ])
    ),
  ].join('\r\n')}`;
}

/** Üretim geçmişi CSV'si; token veya hassas alan içermez. */
export function dizgiGecmisCsv(kayitlar: DizgiHareketKaydi[]): string {
  const baslik = csvSatir([
    'Tarih / Saat',
    'Takip Kodu',
    'Kart / Model',
    'Kod',
    'İşlem',
    'Adet',
    'Yapan',
    'Not',
    'Kaynak',
  ]);
  return `\uFEFF${[
    baslik,
    ...kayitlar.map((k) =>
      csvSatir([
        formatDateTime(k.zaman),
        k.takip_kodu,
        k.part_ad,
        k.part_kod,
        k.asama,
        k.adet,
        k.yapan ? dizgiFirmaAdi(k.yapan) : '',
        k.not,
        k.kaynak,
      ])
    ),
  ].join('\r\n')}`;
}
