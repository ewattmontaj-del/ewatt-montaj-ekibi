/**
 * EWatt ürün (30×15 mm) ve koli (60×40 mm) etiket şablonları.
 *
 * Her iki şablon da yazdırma, PNG ve PDF çıktısında aynı SVG kaynağını kullanır.
 * QR kod içeriği yalnızca seri numarasıdır (EWA-xxxxxx); etiket üzerinde seri
 * numarası veya üretim tarihi metni basılmaz.
 */
import * as QRCode from 'qrcode';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DPI = 300;

/**
 * Kurumsal EWatt logosu (yeşil araba + EWatt + STK • MFG • SRV), şeffaf zeminli.
 * `public/ewatt-small-label-logo.png` dosyasından Base64 olarak gömülüdür.
 * Böylece yazdırma penceresi logo için ağ isteği beklemez ve ilk baskıda da
 * logo anında görünür. Aynı `/ewatt-logo.png` kaynağından üretilir; yazdırmada ağ isteği beklemez.
 */
export const EWATT_LABEL_LOGO_DATA_URL =
  'data:image/png;base64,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';

export const URUN_ETIKET_GENISLIK_MM = 30;
export const URUN_ETIKET_YUKSEKLIK_MM = 15;
export const KOLI_ETIKET_GENISLIK_MM = 60;
export const KOLI_ETIKET_YUKSEKLIK_MM = 40;

const mmToPx = (mm: number): number => Math.round((mm / 25.4) * DPI);

/** 30 × 15 mm @ 300 DPI. */
export const URUN_ETIKET_GENISLIK_PX = mmToPx(URUN_ETIKET_GENISLIK_MM);
export const URUN_ETIKET_YUKSEKLIK_PX = mmToPx(URUN_ETIKET_YUKSEKLIK_MM);
/** 60 × 40 mm @ 300 DPI. */
export const KOLI_ETIKET_GENISLIK_PX = mmToPx(KOLI_ETIKET_GENISLIK_MM);
export const KOLI_ETIKET_YUKSEKLIK_PX = mmToPx(KOLI_ETIKET_YUKSEKLIK_MM);

/** Etiket şablonlarının ihtiyaç duyduğu minimum cihaz bilgisi. */
export interface EtiketCihaz {
  seri_no: string;
  /** Model kodu (örn. PT-22E). */
  model?: string | null;
  /** Uzun model adı; güç bilgisi buradan da okunabilir. */
  tam_ad?: string | null;
  /** Hazır güç metni (örn. "22 kW AC"). */
  guc?: string | null;
  renk?: string | null;
  uretim_tarihi?: string | null;
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Etiketlerde kullanılan gömülü orijinal arabalı EWatt logosu. */
export function ewattLogoUrl(): string {
  return EWATT_LABEL_LOGO_DATA_URL;
}

/** Geriye dönük uyumluluk: gömülü logo anında hazırdır, ağ beklemez. */
export function getEwattLogoDataUrl(): Promise<string> {
  return Promise.resolve(EWATT_LABEL_LOGO_DATA_URL);
}

/** QR kodu SVG olarak üretir; modüller keskin kenarlı tek bir path'e yazılır. */
export function qrCodeSvg(value: string, marginModules = 2): string {
  const qr = QRCode.create(String(value ?? ''), { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const margin = Math.max(0, marginModules);
  const total = size + margin * 2;
  let path = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (qr.modules.get(row, col)) {
        path += `M${col + margin} ${row + margin}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${total} ${total}" width="${total}" height="${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}

export function qrCodeDataUrl(value: string): string {
  return `data:image/svg+xml;base64,${utf8ToBase64(qrCodeSvg(value))}`;
}

/** Güç metnini model/tam ad içinden çıkarır; bulunamazsa 22 kW AC varsayılır. */
export function etiketGuc(device: EtiketCihaz): string {
  const explicit = String(device.guc ?? '').trim();
  if (explicit) return explicit;

  const kaynaklar = [device.tam_ad, device.model].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  for (const metin of kaynaklar) {
    const kw = metin.match(/(\d+(?:[.,]\d+)?)\s*kW(?:\s*(AC|DC))?/i);
    if (kw) {
      const deger = kw[1].replace(',', '.');
      return `${deger} kW ${(kw[2] || 'AC').toUpperCase()}`;
    }
  }

  const kod = String(device.model ?? '').match(/(?:^|[-\s])(\d{1,2})(?:[.,](\d+))?\s*E(?:$|[-\s])/i);
  if (kod) {
    return `${kod[1]}${kod[2] ? `.${kod[2]}` : ''} kW AC`;
  }
  return '22 kW AC';
}

/** Ürün etiketi (30×15 mm): sol logo, sağ üst model kapsülü, sağ alt QR. */
export function buildUrunEtiketiSvg(device: EtiketCihaz, logoHref: string): string {
  const W = URUN_ETIKET_GENISLIK_PX;
  const H = URUN_ETIKET_YUKSEKLIK_PX;
  const orta = Math.round(W / 2);
  const sagMerkez = orta + (W - orta) / 2;
  const model = String(device.model ?? '').trim() || '—';
  const qr = qrCodeDataUrl(String(device.seri_no ?? '').trim());

  const modelFont = model.length > 9 ? 15 : model.length > 7 ? 17 : 20;
  const capsuleH = 34;
  const capsuleY = 16;
  const capsuleW = Math.min(126, Math.max(58, model.length * modelFont * 0.62 + 24));
  const capsuleX = sagMerkez - capsuleW / 2;
  const capsuleCenterY = capsuleY + capsuleH / 2;
  const cizgiSolBas = orta + 10;
  const cizgiSolBit = Math.max(cizgiSolBas, capsuleX - 5);
  const cizgiSagBas = Math.min(W - 10, capsuleX + capsuleW + 5);
  const cizgiSagBit = W - 10;

  const qrSize = 104;
  const qrX = orta + (W - orta - qrSize) / 2;
  const qrY = 62;

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" shape-rendering="geometricPrecision">
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="9" ry="9" fill="#ffffff" stroke="#0f172a" stroke-width="1"/>
  <image href="${escapeXml(logoHref)}" x="17" y="20" width="143" height="137" preserveAspectRatio="xMidYMid meet"/>
  <line x1="${orta}" y1="10" x2="${orta}" y2="${H - 10}" stroke="#c8c8c8" stroke-width="1"/>
  <rect x="${capsuleX}" y="${capsuleY}" width="${capsuleW}" height="${capsuleH}" rx="${capsuleH / 2}" ry="${capsuleH / 2}" fill="#5EBE2F"/>
  <line x1="${cizgiSolBas}" y1="${capsuleCenterY}" x2="${cizgiSolBit}" y2="${capsuleCenterY}" stroke="#0f172a" stroke-width="1"/>
  <line x1="${cizgiSagBas}" y1="${capsuleCenterY}" x2="${cizgiSagBit}" y2="${capsuleCenterY}" stroke="#0f172a" stroke-width="1"/>
  <text x="${sagMerkez}" y="${capsuleCenterY + modelFont * 0.35}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${modelFont}" font-weight="800" fill="#ffffff">${escapeXml(model)}</text>
  <image href="${qr}" x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"/>
</svg>`;
}

/**
 * Koli etiketi (60×40 mm): sol üst büyük logo, sağ üst model kodu + yeşil
 * çerçeveli "ŞARJ CİHAZI" rozeti, solda büyük QR, sağda Model/Güç satırları ve
 * en altta marka satırı. İçeride ek yatay ayırıcı çizgi kullanılmaz.
 */
export function buildKoliEtiketiSvg(device: EtiketCihaz, logoHref: string): string {
  const W = KOLI_ETIKET_GENISLIK_PX;
  const H = KOLI_ETIKET_YUKSEKLIK_PX;
  const model = String(device.model ?? '').trim() || '—';
  const guc = etiketGuc(device);
  const qr = qrCodeDataUrl(String(device.seri_no ?? '').trim());

  const cerceve = 4;
  const sagBosluk = 28;
  const sagKenar = W - sagBosluk;

  // Sol üst: orijinal arabalı EWatt logosu, geniş ve ferah.
  const logoX = 24;
  const logoY = 16;
  const logoW = 150;
  const logoH = 114;

  // Sağ üst: büyük model kodu ve hemen altında ince yeşil çerçeveli rozet.
  const modelFont = Math.max(
    24,
    Math.min(48, Math.floor((sagKenar - 200) / (Math.max(model.length, 1) * 0.62)))
  );
  const modelBaselineY = 64;
  const rozetYazi = 'ŞARJ CİHAZI';
  const rozetFont = 17;
  const rozetYaziW =
    rozetYazi.length * rozetFont * 0.62 + (rozetYazi.length - 1) * 1.1;
  const rozetW = Math.max(148, Math.ceil(rozetYaziW + 30));
  const rozetH = 30;
  const rozetX = sagKenar - rozetW;
  const rozetY = 76;
  const rozetMerkezY = rozetY + rozetH / 2;

  // Orta sol: büyük, keskin QR kod (içeriği seri numarası).
  const qrSize = 228;
  const qrX = 28;
  const qrY = 138;

  // Orta sağ: QR'ın sağında yalnızca Model ve Güç satırları.
  const metinX = qrX + qrSize + 34;
  const metinGenislik = sagKenar - metinX;
  const satirlar = [`Model: ${model}`, `Güç: ${guc}`];
  const enUzunSatir = Math.max(...satirlar.map((satir) => satir.length), 1);
  const bilgiFont = Math.max(
    22,
    Math.min(38, Math.floor(metinGenislik / (enUzunSatir * 0.58)))
  );
  const bilgiMerkezY = qrY + qrSize / 2;
  const satirBosluk = bilgiFont * 1.7;
  const birinciBaseline = bilgiMerkezY - satirBosluk / 2 + bilgiFont * 0.35;
  const ikinciBaseline = bilgiMerkezY + satirBosluk / 2 + bilgiFont * 0.35;

  // En alt: tam genişliğe dengeli oturan marka satırı.
  const altY = H - 28;

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" shape-rendering="geometricPrecision">
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="${cerceve}" y="${cerceve}" width="${W - cerceve * 2}" height="${H - cerceve * 2}" rx="20" ry="20" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5"/>
  <image href="${escapeXml(logoHref)}" x="${logoX}" y="${logoY}" width="${logoW}" height="${logoH}" preserveAspectRatio="xMidYMid meet"/>
  <text x="${sagKenar}" y="${modelBaselineY}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="${modelFont}" font-weight="800" letter-spacing="0.5" fill="#0f172a">${escapeXml(model)}</text>
  <rect x="${rozetX}" y="${rozetY}" width="${rozetW}" height="${rozetH}" rx="${rozetH / 2}" ry="${rozetH / 2}" fill="#ffffff" stroke="#16a34a" stroke-width="1.5"/>
  <text x="${rozetX + rozetW / 2}" y="${rozetMerkezY + rozetFont * 0.35}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${rozetFont}" font-weight="800" letter-spacing="1.1" fill="#15803d">${escapeXml(rozetYazi)}</text>
  <image href="${qr}" x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"/>
  <text x="${metinX}" y="${birinciBaseline}" font-family="Arial, Helvetica, sans-serif" font-size="${bilgiFont}" font-weight="800" fill="#0f172a"><tspan>Model:</tspan><tspan dx="8" font-weight="700">${escapeXml(model)}</tspan></text>
  <text x="${metinX}" y="${ikinciBaseline}" font-family="Arial, Helvetica, sans-serif" font-size="${bilgiFont}" font-weight="800" fill="#0f172a"><tspan>Güç:</tspan><tspan dx="8" font-weight="700">${escapeXml(guc)}</tspan></text>
  <text x="${W / 2}" y="${altY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="800" letter-spacing="0.4" textLength="${W - 120}" lengthAdjust="spacing" fill="#0f172a">Evvatt Elektrikli Araç Şarj Çözümleri</text>
</svg>`;
}
