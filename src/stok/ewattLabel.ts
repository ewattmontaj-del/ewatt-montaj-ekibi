/**
 * EWatt ürün etiketi — 30 × 10 mm, yatay, 300 DPI.
 *
 * Yalnızca bu 30×10 mm etikete özel araba + şarj fişli EWatt amblemi kullanılır.
 * Sol bölümde küçük logo + ince ayırıcı, sağ bölümde koyu seri
 * numarası ve hemen altında gerçek CODE128 barkod bulunur.
 *
 * Seri numarası standardı (EWA-000123) ve eski seri uyumluluğu serial.ts üzerinden
 * yönetilir. Üretim yine çağıran tarafça (stok_next_serial) yapılır.
 */
import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { EWATT_SMALL_LABEL_LOGO_SRC } from '../lib/brand';

export {
  EWATT_SERIAL_PATTERN,
  EWATT_SERIAL_PREFIX,
  EWATT_SERIAL_SEQUENCE_DIGITS,
  formatEwattSerial,
  isEwattSerial,
  isLegacyEwattSerial,
  normalizeEwattSerial,
  serialLookupCandidates,
} from './serial';

const LABEL_W_MM = 30;
const LABEL_H_MM = 10;
const DPI = 300;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Yalnızca bu 30×10 mm küçük etikete özel araba + şarj fişli EWatt amblemi. */
const LOGO_PATH = EWATT_SMALL_LABEL_LOGO_SRC;

/** 30 mm @ 300 DPI = 354.33 px; 10 mm @ 300 DPI = 118.11 px. */
export const LABEL_WIDTH_PX = Math.round((LABEL_W_MM / 25.4) * DPI);
export const LABEL_HEIGHT_PX = Math.round((LABEL_H_MM / 25.4) * DPI);

/* 354 × 118 px alan için oranlar: sol ~%32 logo, sağ ~%68 seri + barkod. */
const LOGO_X = 6;
const LOGO_W = 100;
const LOGO_H = 77;
const LOGO_Y = Math.round((LABEL_HEIGHT_PX - LOGO_H) / 2);
const DIVIDER_X = 113;
const RIGHT_X1 = 121;
const RIGHT_X2 = 348;
/** Sağ kolon içindeki barkod alanı; taşmayı önlemek için padding bırakılır. */
const RIGHT_PADDING_X = 5;
const BARCODE_AREA_X = RIGHT_X1 + RIGHT_PADDING_X;
const BARCODE_AREA_W = RIGHT_X2 - RIGHT_PADDING_X - BARCODE_AREA_X;
const BARCODE_TOP = 38;
const BARCODE_AREA_H = LABEL_HEIGHT_PX - BARCODE_TOP - 6;
/** 300 DPI'de ~0.10 mm çubuk; USB lazer okuyucu ve kamera için net. */
const BARCODE_MODULE_PX = 1.2;
const BARCODE_BAR_HEIGHT_PX = 48;
/** Code128 10 modül kuralı: 1.2 px × 10 = 12 px temiz beyaz sessiz bölge. */
const BARCODE_QUIET = BARCODE_MODULE_PX * 10;
const SERIAL_Y = 30;

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeSerial(value: unknown): string {
  return String(value ?? '').trim();
}

function logoUrl(): string {
  return new URL(LOGO_PATH, window.location.href).href;
}

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function svgDimension(svg: SVGSVGElement, attribute: 'width' | 'height', fallback: number): number {
  const value = Number.parseFloat(svg.getAttribute(attribute) || '');
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * JsBarcode ile gerçek CODE128 üretir ve sessiz bölgeyi içine alan esnek bir
 * SVG oluşturur. width/viewBox ve preserveAspectRatio sayesinde etiket içindeki
 * sağ kolona orantılı olarak sığar; sabit piksel genişliği taşmaya yol açmaz.
 */
function barcodeSvg(serial: string): { markup: string; width: number; height: number } {
  const bars = document.createElementNS(SVG_NS, 'svg');
  JsBarcode(bars, serial, {
    format: 'CODE128',
    displayValue: false,
    margin: 0,
    width: BARCODE_MODULE_PX,
    height: BARCODE_BAR_HEIGHT_PX,
    lineColor: '#000000',
    background: '#ffffff',
  });

  const barsWidth = svgDimension(bars, 'width', 150);
  const barsHeight = svgDimension(bars, 'height', BARCODE_BAR_HEIGHT_PX);
  const width = barsWidth + BARCODE_QUIET * 2;
  const height = barsHeight + BARCODE_QUIET * 2;

  const outer = document.createElementNS(SVG_NS, 'svg');
  outer.setAttribute('viewBox', `0 0 ${width} ${height}`);
  outer.setAttribute('width', '100%');
  outer.setAttribute('height', '100%');
  outer.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  outer.setAttribute('shape-rendering', 'crispEdges');
  outer.setAttribute('style', 'max-width:100%;height:auto;');

  const background = document.createElementNS(SVG_NS, 'rect');
  background.setAttribute('x', '0');
  background.setAttribute('y', '0');
  background.setAttribute('width', String(width));
  background.setAttribute('height', String(height));
  background.setAttribute('fill', '#ffffff');
  outer.appendChild(background);

  const shiftedBars = document.createElementNS(SVG_NS, 'g');
  shiftedBars.setAttribute('transform', `translate(${BARCODE_QUIET} ${BARCODE_QUIET})`);
  shiftedBars.setAttribute('shape-rendering', 'crispEdges');
  while (bars.firstChild) shiftedBars.appendChild(bars.firstChild);
  outer.appendChild(shiftedBars);

  return {
    markup: new XMLSerializer().serializeToString(outer),
    width,
    height,
  };
}

/**
 * Etiketin tamamını tek SVG olarak üretir. Yazdırma, PNG ve PDF aynı SVG'yi
 * kullandığı için seri ile barkod her zaman aynı veriyi taşır.
 */
export function buildLabelSvg(serialInput: unknown, logoHref = logoUrl()): string {
  const serial = normalizeSerial(serialInput);
  const barcode = barcodeSvg(serial);

  // Barkod alanı sabit pikselle değil, sağ kolonun ölçeğiyle sınırlandırılır.
  const scale = Math.min(
    1,
    BARCODE_AREA_W / barcode.width,
    BARCODE_AREA_H / barcode.height
  );
  const drawWidth = barcode.width * scale;
  const drawHeight = barcode.height * scale;
  const barcodeX = BARCODE_AREA_X + (BARCODE_AREA_W - drawWidth) / 2;
  const barcodeCenterX = barcodeX + drawWidth / 2;

  const barcodeDataUrl = `data:image/svg+xml;base64,${utf8ToBase64(barcode.markup)}`;
  const fontSize = Math.min(18, Math.max(8, (BARCODE_AREA_W - 8) / (serial.length * 0.62)));

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${LABEL_WIDTH_PX} ${LABEL_HEIGHT_PX}" width="${LABEL_WIDTH_PX}" height="${LABEL_HEIGHT_PX}" shape-rendering="geometricPrecision">
  <rect x="0" y="0" width="${LABEL_WIDTH_PX}" height="${LABEL_HEIGHT_PX}" fill="#ffffff"/>
  <rect x="1" y="1" width="${LABEL_WIDTH_PX - 2}" height="${LABEL_HEIGHT_PX - 2}" rx="3" ry="3" fill="#ffffff" stroke="#b4b4b4" stroke-width="1"/>
  <image href="${escapeXml(logoHref)}" x="${LOGO_X}" y="${LOGO_Y}" width="${LOGO_W}" height="${LOGO_H}" preserveAspectRatio="xMidYMid meet"/>
  <line x1="${DIVIDER_X}" y1="8" x2="${DIVIDER_X}" y2="${LABEL_HEIGHT_PX - 8}" stroke="#c8c8c8" stroke-width="1"/>
  <text x="${barcodeCenterX}" y="${SERIAL_Y}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="0.2" fill="#000000">${escapeXml(serial)}</text>
  <rect x="${barcodeX}" y="${BARCODE_TOP}" width="${drawWidth}" height="${drawHeight}" fill="#ffffff"/>
  <image href="${barcodeDataUrl}" x="${barcodeX}" y="${BARCODE_TOP}" width="${drawWidth}" height="${drawHeight}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" style="max-width:100%;max-height:100%;"/>
</svg>`;
}

/** Küçük etiketleri 30×10 mm sayfalarda yazdırmak için HTML üretir. */
export async function buildLabelPrintHtml(seriler: unknown[]): Promise<string> {
  const list = (seriler || []).map(normalizeSerial).filter(Boolean);
  // Logo ve barkod data URL olarak gömülür; yeni pencere açıldığında ağ isteği yoktur.
  const logoDataUrl = await getEmbeddedLogoDataUrl();
  const labels = list
    .map((seri) => `<div class="label">${buildLabelSvg(seri, logoDataUrl)}</div>`)
    .join('');

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt - 30x10 mm Ürün Etiketleri</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    @page { size: 30mm 10mm; margin: 0; }
    html, body { width: 30mm; height: 10mm; margin: 0; padding: 0; background: #fff; }
    .label { width: 30mm; height: 10mm; overflow: hidden; page-break-after: always; break-after: page; }
    .label:last-child { page-break-after: auto; break-after: auto; }
    .label svg { display: block; width: 30mm; height: 10mm; max-width: 100%; max-height: 100%; }
  </style>
</head>
<body>
  ${labels}
</body>
</html>`;
}

async function loadLogoDataUrl(): Promise<string> {
  const response = await fetch(logoUrl());
  if (!response.ok) throw new Error('Logo yüklenemedi.');
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Logo okunamadı.'));
    reader.readAsDataURL(blob);
  });
}

/** Logo bir kez fetch + FileReader ile data URL'e çevrilir ve yazdırmada yeniden kullanılır. */
let logoDataUrlPromise: Promise<string> | null = null;
function getEmbeddedLogoDataUrl(): Promise<string> {
  if (!logoDataUrlPromise) {
    logoDataUrlPromise = loadLogoDataUrl().catch((error) => {
      logoDataUrlPromise = null;
      throw error;
    });
  }
  return logoDataUrlPromise;
}

async function svgToCanvas(svg: string): Promise<HTMLCanvasElement> {
  const image = new Image();
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Etiket görseli oluşturulamadı.'));
    image.src = src;
  });

  const canvas = document.createElement('canvas');
  canvas.width = LABEL_WIDTH_PX;
  canvas.height = LABEL_HEIGHT_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas bağlamı alınamadı.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, LABEL_WIDTH_PX, LABEL_HEIGHT_PX);
  ctx.drawImage(image, 0, 0, LABEL_WIDTH_PX, LABEL_HEIGHT_PX);
  return canvas;
}

/** Etiketi 300 DPI canvas olarak render eder (PNG ve PDF ortak kaynağı). */
export async function renderEwattLabelCanvas(serial: unknown): Promise<HTMLCanvasElement> {
  const logo = await loadLogoDataUrl();
  return svgToCanvas(buildLabelSvg(serial, logo));
}

function safeFileName(serial: string): string {
  return serial.replace(/[^A-Za-z0-9_-]+/g, '_') || 'ewatt-etiket';
}

function triggerDownload(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function readUInt32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>>
    0
  );
}

function writeUInt32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** PNG'ye gerçek 300 DPI pHYs bloğu ekler (354x118 px = 30x10 mm). */
function withPngDpi(dataUrl: string): string {
  const base64 = dataUrl.substring(dataUrl.indexOf(',') + 1);
  const bytes = base64ToBytes(base64);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (signature.some((value, index) => bytes[index] !== value)) return dataUrl;

  let offset = signature.length;
  while (offset + 12 <= bytes.length) {
    const length = readUInt32(bytes, offset);
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    if (type === 'IHDR') {
      const insertAt = offset + 12 + length;
      const ppm = Math.round(DPI / 0.0254);
      const chunk = new Uint8Array(21);
      writeUInt32(chunk, 0, 9);
      chunk[4] = 0x70; // p
      chunk[5] = 0x48; // H
      chunk[6] = 0x59; // Y
      chunk[7] = 0x73; // s
      writeUInt32(chunk, 8, ppm);
      writeUInt32(chunk, 12, ppm);
      chunk[16] = 1; // metre
      writeUInt32(chunk, 17, crc32(chunk.subarray(4, 17)));

      const output = new Uint8Array(bytes.length + chunk.length);
      output.set(bytes.subarray(0, insertAt), 0);
      output.set(chunk, insertAt);
      output.set(bytes.subarray(insertAt), insertAt + chunk.length);
      return `data:image/png;base64,${bytesToBase64(output)}`;
    }
    offset += 12 + length;
  }
  return dataUrl;
}

/** Etiketi 354 × 118 px (30 × 10 mm @ 300 DPI) PNG olarak indirir. */
export async function downloadEwattLabelPng(serialInput: unknown): Promise<void> {
  const serial = normalizeSerial(serialInput);
  if (!serial) return;
  const canvas = await renderEwattLabelCanvas(serial);
  triggerDownload(withPngDpi(canvas.toDataURL('image/png')), `${safeFileName(serial)}.png`);
}

/** Etiketi gerçek 30 × 10 mm yatay sayfada PDF olarak indirir. */
export async function downloadEwattLabelPdf(serialInput: unknown): Promise<void> {
  const serial = normalizeSerial(serialInput);
  if (!serial) return;
  const canvas = await renderEwattLabelCanvas(serial);
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [LABEL_W_MM, LABEL_H_MM],
    compress: true,
  });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, LABEL_W_MM, LABEL_H_MM, undefined, 'FAST');
  pdf.save(`${safeFileName(serial)}.pdf`);
}
