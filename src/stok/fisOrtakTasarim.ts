/**
 * EWATT fiş / sicil belgelerinin ortak kurumsal tasarım sabitleri.
 *
 * Referans belge: STOK ÇIKIŞ FİŞİ (`src/stok/fisYazdir.ts`).
 * `fisYazdir.ts`, `cihazSiciliPdf.ts` ve `ServiceReceiptModal.tsx` aynı
 * paleti, aynı logo boyutunu ve aynı kurumsal başlık/alt bilgi metinlerini
 * bu dosyadan okur; böylece ekran önizlemesi, yazdırma ve PDF çıktısı
 * birebir aynı görünür.
 *
 * Eski yeşil vurgular (#10B981 / #5EBE2F / #3fb833) kullanılmaz.
 */

export const FIS_RENKLER = {
  /** Türk bayrağı ve kurumsal başlıktaki ilk vurgu noktası. */
  kirmizi: '#E30A17',
  /** Kurumsal başlıktaki ikinci vurgu noktası. */
  mavi: '#2D9CDB',
  /** Tablo başlıkları, rozetler ve vurgu çizgileri. */
  kurumsalMavi: '#1D70B8',
  /** Belge başlığı ve ana metin. */
  lacivert: '#0B1F3A',
  /** Yuvarlatılmış açık bilgi kutularının zeminı. */
  acikKutu: '#FAFCFF',
  /** Bilgi kutularının çerçevesi. */
  kutuCerceve: '#CFDCEB',
  /** Tablo hücre çerçevesi. */
  tabloCerceve: '#CBD8E8',
  /** Çift satırlı tablo zeminı. */
  zebra: '#F1F5FA',
  /** Özet / rozet zeminı. */
  ozet: '#EAF3FB',
  /** İkincil etiketler. */
  muted: '#5B6B80',
  beyaz: '#FFFFFF',
  /** İmza altı noktalı çizgi. */
  imzaCizgi: '#7B8CA3',
} as const;

/** HTML belgelerde kullanılan yazı tipi ailesi. */
export const FIS_YAZI_TIPI = "'Segoe UI', Arial, sans-serif";

/** SVG → canvas dönüşümünde aynı sonucu veren yazı tipi ailesi. */
export const FIS_SVG_YAZI_TIPI = 'Segoe UI, Arial, sans-serif';

/** Tüm fişlerde ortalanan logo boyutu (mm). */
export const FIS_LOGO_MM = 24;

export const FIS_MARKA_METNI = 'EWATT • STK • MFG • SRV';
export const FIS_MARKA_ALT_METNI = 'STOK • ÜRETİM • TEKNİK SERVİS';
export const FIS_ALT_BILGI_METNI =
  'EWATT • STK • MFG • SRV — Stok, Üretim ve Teknik Servis Takip Sistemi';

export const FIS_IMZA_BIR = 'DÜZENLEYEN / YETKİLİ';
export const FIS_IMZA_IKI = 'TESLİM ALAN / MÜŞTERİ';

/** Kırmızı-mavi noktalı kurumsal marka satırı (HTML). */
export function fisMarkaHtml(): string {
  const { kirmizi, mavi, lacivert } = FIS_RENKLER;
  return `<span style="color:${lacivert};font-weight:900">EWATT</span> <span style="color:${kirmizi};font-weight:900">•</span> <span style="color:${lacivert};font-weight:700">STK</span> <span style="color:${mavi};font-weight:900">•</span> <span style="color:${lacivert};font-weight:700">MFG</span> <span style="color:${kirmizi};font-weight:900">•</span> <span style="color:${lacivert};font-weight:700">SRV</span>`;
}

/** Alt bilgi satırı: kırmızı-mavi noktalı marka + sistem açıklaması (HTML). */
export function fisAltBilgiHtml(): string {
  return `${fisMarkaHtml()} <span style="color:${FIS_RENKLER.muted};font-weight:600">— Stok, Üretim ve Teknik Servis Takip Sistemi</span>`;
}

/** SVG belgeler için aynı marka satırı (tspan'larla renklendirilir). */
export function fisMarkaSvg(
  x: number,
  y: number,
  fontSize: number,
  anchor: 'start' | 'middle' | 'end' = 'middle'
): string {
  const { kirmizi, mavi, lacivert } = FIS_RENKLER;
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="${fontSize}" font-weight="900" letter-spacing="0.2" fill="${lacivert}">EWATT <tspan fill="${kirmizi}">•</tspan> STK <tspan fill="${mavi}">•</tspan> MFG <tspan fill="${kirmizi}">•</tspan> SRV</text>`;
}

/** SVG belgeler için aynı alt bilgi satırı. */
export function fisAltBilgiSvg(
  x: number,
  y: number,
  fontSize: number,
  anchor: 'start' | 'middle' | 'end' = 'middle'
): string {
  const { muted } = FIS_RENKLER;
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="${fontSize}" font-weight="600" fill="${muted}">EWATT <tspan fill="${FIS_RENKLER.kirmizi}" font-weight="900">•</tspan> STK <tspan fill="${FIS_RENKLER.mavi}" font-weight="900">•</tspan> MFG <tspan fill="${FIS_RENKLER.kirmizi}" font-weight="900">•</tspan> SRV <tspan fill="${muted}">— Stok, Üretim ve Teknik Servis Takip Sistemi</tspan></text>`;
}
