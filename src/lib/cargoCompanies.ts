/**
 * KARGO FİRMALARI YAPILANDIRMASI
 * ------------------------------------------------------------------
 * Kargo firmalarını veya resmi site adreslerini değiştirmek için
 * SADECE bu dosyayı düzenlemeniz yeterlidir.
 *
 * - `CARGO_COMPANIES`: Formdaki seçim listesinin sırası (28 firma, "Diğer" en sonda).
 * - `CARGO_COMPANY_WEBSITES`: Firma adı -> resmi site ana sayfası.
 *
 * NOT: Yalnızca firmaların resmi ana sayfa adresleri kullanılır.
 * Takip numarası, firma sitesine müşteri tarafından elle yapıştırılır.
 */

export const CARGO_COMPANIES = [
  'Aras Kargo',
  'Yurtiçi Kargo',
  'PTT Kargo',
  'Sürat Kargo',
  'DHL eCommerce (MNG)',
  'HepsiJet',
  'Trendyol Express',
  'Kolay Gelsin',
  'Sendeo',
  'Kargoist',
  'KargoTürk',
  'UPS',
  'DHL Express',
  'FedEx',
  'Gönderi',
  'Borusan Lojistik',
  'Ceva Lojistik',
  'Pronto',
  'Mikro Kargo',
  'Koçgiller',
  'Ulusoy Kargo',
  'Ünsped',
  'Hepsiburada Kargo',
  'Getir Kargo',
  'Yurtiçi Express',
  'Doğru Kargo',
  'Kargo Bu Taraf',
  'Diğer',
] as const;

export type CargoCompany = (typeof CARGO_COMPANIES)[number];

/**
 * Her firmanın resmi site ana sayfası.
 * Boş string ('') = resmi site henüz bilinmiyor; bu durumda bağlantı gösterilmez.
 */
export const CARGO_COMPANY_WEBSITES: Record<CargoCompany, string> = {
  'Aras Kargo': 'https://www.araskargo.com.tr/tr/',
  'Yurtiçi Kargo': 'https://www.yurticikargo.com/',
  'PTT Kargo': 'https://www.ptt.gov.tr/',
  'Sürat Kargo': 'https://www.suratkargo.com.tr/',
  'DHL eCommerce (MNG)': 'https://www.mngkargo.com.tr/',
  'HepsiJet': 'https://www.hepsijet.com/',
  'Trendyol Express': 'https://www.trendyolexpress.com/',
  'Kolay Gelsin': 'https://www.kolaygelsin.com/',
  'Sendeo': 'https://www.sendeo.com.tr/',
  'Kargoist': 'https://www.kargoist.com/',
  'KargoTürk': 'https://www.kargoturk.com.tr/',
  'UPS': 'https://www.ups.com/tr/tr/',
  'DHL Express': 'https://www.dhl.com/tr-tr/home.html',
  'FedEx': 'https://www.fedex.com/tr-tr/home.html',
  'Gönderi': 'https://gon.com.tr/',
  'Borusan Lojistik': 'https://www.borusanlojistik.com/',
  'Ceva Lojistik': 'https://www.cevalogistics.com/',
  'Pronto': '',
  'Mikro Kargo': '',
  'Koçgiller': '',
  'Ulusoy Kargo': 'https://ulusoy.com/',
  'Ünsped': 'https://www.unsped.com/',
  'Hepsiburada Kargo': 'https://www.hepsiburada.com/',
  'Getir Kargo': 'https://www.getir.com/',
  'Yurtiçi Express': '',
  'Doğru Kargo': '',
  'Kargo Bu Taraf': '',
  'Diğer': '',
};

/**
 * Eski kayıtlardaki kısa firma adlarını yeni adlara çevirir.
 * Böylece MNG -> DHL eCommerce (MNG) geçişinde eski kayıtlar bozulmaz.
 */
const CARGO_COMPANY_ALIASES: Record<string, CargoCompany> = {
  'Aras': 'Aras Kargo',
  'Yurtiçi': 'Yurtiçi Kargo',
  'PTT': 'PTT Kargo',
  'Sürat': 'Sürat Kargo',
  'MNG': 'DHL eCommerce (MNG)',
};

export function normalizeCargoCompanyName(company?: string | null): string {
  const trimmed = (company || '').trim();
  if (!trimmed) return '';
  return CARGO_COMPANY_ALIASES[trimmed] || trimmed;
}

/** Firmanın resmi site ana sayfasını döndürür; bilinmiyorsa `null`. */
export function getCargoCompanyWebsite(company?: string | null): string | null {
  const normalized = normalizeCargoCompanyName(company);
  if (!normalized) return null;
  return CARGO_COMPANY_WEBSITES[normalized as CargoCompany] || null;
}

/**
 * Kargo bilgisi doluysa firmanın resmi site ana sayfasını döndürür.
 * Deep-link üretilmez; takip numarası firma sitesine elle yapıştırılır.
 */
export function getCargoTrackingUrl(
  company?: string | null,
  trackingNo?: string | null
): string | null {
  if (!(trackingNo || '').trim()) return null;
  return getCargoCompanyWebsite(company);
}
