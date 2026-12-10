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
 * Orijinal arabalı EWatt amblemi (yeşil araba + yeşil E + mavi Watt).
 * `public/ewatt-small-label-logo.png` dosyasından Base64 olarak gömülüdür.
 * Böylece yazdırma penceresi logo için ağ isteği beklemez ve ilk baskıda da
 * logo anında görünür. Uygulama ikonu (`/ewatt-logo.png`) burada kullanılmaz.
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
