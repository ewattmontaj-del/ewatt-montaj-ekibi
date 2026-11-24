/**
 * EWatt ürün etiketi — 50 × 20 mm, yatay, 300 DPI.
 *
 * Referans görseldeki orijinal EWatt logosu (yeşil araç + yeşil/mavi yazı)
 * kullanılır. Sağ üstte seri numarası, sağ altta aynı seriyi taşıyan gerçek
 * CODE128 barkod bulunur. Ürün etiketinde ekip yazısı yer almaz.
 *
 * Seri numarası standardı (EWA-000123) ve eski seri uyumluluğu serial.ts üzerinden
 * yönetilir. Üretim yine çağıran tarafça (stok_next_serial) yapılır.
 */
import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';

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

const LABEL_W_MM = 50;
const LABEL_H_MM = 20;
const DPI = 300;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Referanstan çıkarılan orijinal EWatt logosu (yeşil araç + yeşil/mavi yazı). */
const LOGO_PATH = '/ewatt-label-logo.png';

/** 50 mm @ 300 DPI = 590.55 px; 20 mm @ 300 DPI = 236.22 px. */
export const LABEL_WIDTH_PX = Math.round((LABEL_W_MM / 25.4) * DPI);
export const LABEL_HEIGHT_PX = Math.round((LABEL_H_MM / 25.4) * DPI);

/* Referans oranlarına göre yerleşim (591 × 236 px). */
const LOGO_X = 12;
const LOGO_W = 172;
const LOGO_H = 133;
const LOGO_Y = Math.round((LABEL_HEIGHT_PX - LOGO_H) / 2);
const DIVIDER_X = 188;
const RIGHT_X1 = 198;
const RIGHT_X2 = 577;
const SERIAL_Y = 56;
const BARCODE_TOP = 86;
const BARCODE_MAX_H = 126;
const BARCODE_QUIET = 6;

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

/** JsBarcode ile seri numarasından gerçek CODE128 üretir. */
function barcodeSvg(serial: string): { markup: string; width: number; height: number } {
  const svg = document.createElementNS(SVG_NS, 'svg');
  JsBarcode(svg, serial, {
    format: 'CODE128',
    displayValue: false,
    margin: 0,
    width: 1.5,
    height: 112,
    lineColor: '#000000',
    background: '#ffffff',
  });
  // 300 DPI çıktıda çubuk kenarlarını keskin tutar (ZXing okunabilirliği).
  svg.setAttribute('shape-rendering', 'crispEdges');

  return {
    markup: new XMLSerializer().serializeToString(svg),
    width: parseInt(svg.getAttribute('width') || '', 10) || 366,
    height: parseInt(svg.getAttribute('height') || '', 10) || 112,
  };
}

/**
 * Etiketin tamamını tek SVG olarak üretir. Yazdırma, PNG ve PDF aynı SVG'yi
 * kullandığı için seri ile barkod her zaman aynı veriyi taşır.
 */
export function buildLabelSvg(serialInput: unknown, logoHref = logoUrl()): string {
  const serial = normalizeSerial(serialInput);
  const barcode = barcodeSvg(serial);

  const rawWidth = barcode.width + BARCODE_QUIET * 2;
  const rawHeight = barcode.height + BARCODE_QUIET * 2;
  const maxWidth = RIGHT_X2 - RIGHT_X1;
  const scale = Math.min(1, maxWidth / rawWidth, BARCODE_MAX_H / rawHeight);
  const drawWidth = rawWidth * scale;
  const drawHeight = rawHeight * scale;
  const barcodeX = RIGHT_X2 - drawWidth;

  const barcodeDataUrl = `data:image/svg+xml;base64,${utf8ToBase64(barcode.markup)}`;
  const fontSize = serial.length > 22 ? Math.max(16, 26 - (serial.length - 22) * 0.7) : 26;

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${LABEL_WIDTH_PX} ${LABEL_HEIGHT_PX}" width="${LABEL_WIDTH_PX}" height="${LABEL_HEIGHT_PX}" shape-rendering="geometricPrecision">
  <rect x="0" y="0" width="${LABEL_WIDTH_PX}" height="${LABEL_HEIGHT_PX}" fill="#ffffff"/>
  <rect x="1" y="1" width="${LABEL_WIDTH_PX - 2}" height="${LABEL_HEIGHT_PX - 2}" rx="6" ry="6" fill="#ffffff" stroke="#b4b4b4" stroke-width="1"/>
  <image href="${escapeXml(logoHref)}" x="${LOGO_X}" y="${LOGO_Y}" width="${LOGO_W}" height="${LOGO_H}" preserveAspectRatio="xMidYMid meet"/>
  <line x1="${DIVIDER_X}" y1="14" x2="${DIVIDER_X}" y2="${LABEL_HEIGHT_PX - 14}" stroke="#c8c8c8" stroke-width="1"/>
  <text x="${RIGHT_X2}" y="${SERIAL_Y}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="#1a1a1a">${escapeXml(serial)}</text>
  <rect x="${barcodeX}" y="${BARCODE_TOP}" width="${drawWidth}" height="${drawHeight}" fill="#ffffff"/>
  <image href="${barcodeDataUrl}" x="${barcodeX + BARCODE_QUIET * scale}" y="${BARCODE_TOP + BARCODE_QUIET * scale}" width="${barcode.width * scale}" height="${barcode.height * scale}" preserveAspectRatio="none" shape-rendering="crispEdges"/>
</svg>`;
}

/** Küçük etiketleri 50×20 mm sayfalarda yazdırmak için HTML üretir. */
export function buildLabelPrintHtml(seriler: unknown[]): string {
  const list = (seriler || []).map(normalizeSerial).filter(Boolean);
  const href = logoUrl();
  const labels = list
    .map((seri) => `<div class="label">${buildLabelSvg(seri, href)}</div>`)
    .join('');

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt · 50x20 mm Ürün Etiketleri (${list.length})</title>
  <style>
    @page { size: 50mm 20mm; margin: 0; }
    html, body { width: 50mm; height: 20mm; margin: 0; padding: 0; background: #fff; }
    .label { width: 50mm; height: 20mm; overflow: hidden; page-break-after: always; break-after: page; }
    .label:last-child { page-break-after: auto; break-after: auto; }
    .label svg { display: block; width: 50mm; height: 20mm; }
  </style>
</head>
<body>
  ${labels}
  <script>
    (function () {
      var done = false;
      function run() { if (done) return; done = true; window.print(); }
      var imgs = Array.prototype.slice.call(document.querySelectorAll('img, image'));
      if (!imgs.length) { run(); return; }
      imgs.forEach(function (img) {
        if (img.complete) run(); else { img.onload = run; img.onerror = run; }
      });
      setTimeout(run, 1200);
    })();
  <\/script>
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

/** PNG'ye gerçek 300 DPI pHYs bloğu ekler (591x236 px = 50x20 mm). */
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

/** Etiketi 591 × 236 px (50 × 20 mm @ 300 DPI) PNG olarak indirir. */
export async function downloadEwattLabelPng(serialInput: unknown): Promise<void> {
  const serial = normalizeSerial(serialInput);
  if (!serial) return;
  const canvas = await renderEwattLabelCanvas(serial);
  triggerDownload(withPngDpi(canvas.toDataURL('image/png')), `${safeFileName(serial)}.png`);
}

/** Etiketi gerçek 50 × 20 mm yatay sayfada PDF olarak indirir. */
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
