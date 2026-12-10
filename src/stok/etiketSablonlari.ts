/**
 * EWatt ürün (30×15 mm) ve koli (60×40 mm) etiket şablonları.
 *
 * Her iki şablon da yazdırma, PNG ve PDF çıktısında aynı SVG kaynağını kullanır.
 * QR kod içeriği yalnızca seri numarasıdır (EWA-xxxxxx); etiket üzerinde seri
 * numarası veya üretim tarihi metni basılmaz.
 */
import * as QRCode from 'qrcode';
import { EWATT_LOGO_SRC } from '../lib/brand';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DPI = 300;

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

export function ewattLogoUrl(): string {
  return new URL(EWATT_LOGO_SRC, window.location.href).href;
}

let logoDataUrlPromise: Promise<string> | null = null;

/** Kurumsal logoyu bir kez fetch eder; yazdırma/indirmelerde yeniden kullanır. */
export function getEwattLogoDataUrl(): Promise<string> {
  if (!logoDataUrlPromise) {
    logoDataUrlPromise = (async () => {
      const response = await fetch(ewattLogoUrl());
      if (!response.ok) throw new Error('Logo yüklenemedi.');
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Logo okunamadı.'));
        reader.readAsDataURL(blob);
      });
    })().catch((error) => {
      logoDataUrlPromise = null;
      throw error;
    });
  }
  return logoDataUrlPromise;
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

function qrCodeDataUrl(value: string): string {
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

/** Koli etiketi (60×40 mm): üst logo + başlık + model, solda QR, sağda model/güç. */
export function buildKoliEtiketiSvg(device: EtiketCihaz, logoHref: string): string {
  const W = KOLI_ETIKET_GENISLIK_PX;
  const H = KOLI_ETIKET_YUKSEKLIK_PX;
  const model = String(device.model ?? '').trim() || '—';
  const guc = etiketGuc(device);
  const qr = qrCodeDataUrl(String(device.seri_no ?? '').trim());

  const qrSize = 196;
  const qrX = 30;
  const qrY = 118;
  const metinX = qrX + qrSize + 34;

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" shape-rendering="geometricPrecision">
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="16" ry="16" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"/>
  <image href="${escapeXml(logoHref)}" x="22" y="12" width="76" height="76" preserveAspectRatio="xMidYMid meet"/>
  <text x="106" y="60" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="800" letter-spacing="1.2" fill="#0f172a">ŞARJ CİHAZI</text>
  <text x="${W - 24}" y="54" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="27" font-weight="800" fill="#0f172a">${escapeXml(model)}</text>
  <line x1="22" y1="100" x2="${W - 22}" y2="100" stroke="#d4d4d4" stroke-width="1"/>
  <image href="${qr}" x="${qrX}" y="${qrY}" width="${qrSize}" height="${qrSize}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"/>
  <text x="${metinX}" y="194" font-family="Arial, Helvetica, sans-serif" font-size="27" font-weight="800" fill="#0f172a">Model: ${escapeXml(model)}</text>
  <text x="${metinX}" y="240" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="700" fill="#334155">Güç: ${escapeXml(guc)}</text>
  <line x1="22" y1="420" x2="${W - 22}" y2="420" stroke="#d4d4d4" stroke-width="1"/>
  <text x="${W / 2}" y="452" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="700" letter-spacing="0.3" fill="#0f172a">Evvatt Elektrikli Araç Şarj Çözümleri</text>
</svg>`;
}
