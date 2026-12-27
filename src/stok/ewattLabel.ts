/**
 * EWatt ürün etiketi — 30 × 15 mm, yatay, 300 DPI.
 *
 * Şablon `etiketSablonlari.ts` içindedir: sol bölümde orijinal arabalı EWatt
 * logosu (Base64 gömülü), sağ üstte yeşil kapsül içinde model kodu, sağ altta
 * seri numarasını taşıyan QR kod.
 * Etiket üzerinde seri numarası veya üretim tarihi metni basılmaz.
 *
 * Seri numarası standardı (EWA-000123) ve eski seri uyumluluğu serial.ts üzerinden
 * yönetilir. Üretim yine çağıran tarafça (stok_next_serial) yapılır.
 */
import { jsPDF } from 'jspdf';
import {
  EtiketCihaz,
  URUN_ETIKET_GENISLIK_MM,
  URUN_ETIKET_GENISLIK_PX,
  URUN_ETIKET_YUKSEKLIK_MM,
  URUN_ETIKET_YUKSEKLIK_PX,
  buildUrunEtiketiSvg,
  ewattLogoUrl,
  getEwattLogoDataUrl,
} from './etiketSablonlari';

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

const LABEL_W_MM = URUN_ETIKET_GENISLIK_MM;
const LABEL_H_MM = URUN_ETIKET_YUKSEKLIK_MM;
const DPI = 300;

export const LABEL_WIDTH_PX = URUN_ETIKET_GENISLIK_PX;
export const LABEL_HEIGHT_PX = URUN_ETIKET_YUKSEKLIK_PX;

type LabelInput = EtiketCihaz | string;

function normalizeDevice(input: LabelInput): EtiketCihaz {
  if (typeof input === 'string') return { seri_no: input.trim() };
  return {
    ...input,
    seri_no: String(input.seri_no ?? '').trim(),
    model: input.model ? String(input.model).trim() : null,
  };
}

/**
 * Etiketin tamamını tek SVG olarak üretir. Yazdırma, PNG ve PDF aynı SVG'yi
 * kullandığı için QR kod her zaman aynı seri numarasını taşır.
 */
export function buildLabelSvg(deviceInput: LabelInput, logoHref = ewattLogoUrl()): string {
  return buildUrunEtiketiSvg(normalizeDevice(deviceInput), logoHref);
}

/** Küçük etiketleri 30×15 mm sayfalarda yazdırmak için HTML üretir. */
export async function buildLabelPrintHtml(devices: LabelInput[]): Promise<string> {
  const list = (devices || []).map(normalizeDevice).filter((device) => device.seri_no);
  // Logo ve QR kodları SVG içine Base64 gömülüdür; ağ isteği yoktur.
  const logoHref = ewattLogoUrl();
  const labels = list
    .map((device) => `<div class="label">${buildLabelSvg(device, logoHref)}</div>`)
    .join('');

  return `\uFEFF<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <title>EWatt - 30x15 mm Ürün Etiketleri</title>
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    @page { size: 30mm 15mm; margin: 0; }
    html, body { width: 30mm; margin: 0; padding: 0; background: #fff; }
    .label { width: 30mm; height: 15mm; overflow: hidden; page-break-after: always; break-after: page; }
    .label:last-child { page-break-after: auto; break-after: auto; }
    .label svg { display: block; width: 30mm; height: 15mm; max-width: 100%; max-height: 100%; }
  </style>
</head>
<body>
  ${labels}
</body>
</html>`;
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
export async function renderEwattLabelCanvas(deviceInput: LabelInput): Promise<HTMLCanvasElement> {
  const logo = await getEwattLogoDataUrl();
  return svgToCanvas(buildLabelSvg(deviceInput, logo));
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

/** PNG'ye gerçek 300 DPI pHYs bloğu ekler (354x177 px = 30x15 mm). */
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

/** Etiketi 354 × 177 px (30 × 15 mm @ 300 DPI) PNG olarak indirir. */
export async function downloadEwattLabelPng(deviceInput: LabelInput): Promise<void> {
  const device = normalizeDevice(deviceInput);
  if (!device.seri_no) return;
  const canvas = await renderEwattLabelCanvas(device);
  triggerDownload(withPngDpi(canvas.toDataURL('image/png')), `${safeFileName(device.seri_no)}.png`);
}

/** Etiketi gerçek 30 × 15 mm yatay sayfada PDF olarak indirir. */
export async function downloadEwattLabelPdf(deviceInput: LabelInput): Promise<void> {
  const device = normalizeDevice(deviceInput);
  if (!device.seri_no) return;
  const canvas = await renderEwattLabelCanvas(device);
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [LABEL_W_MM, LABEL_H_MM],
    compress: true,
  });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, LABEL_W_MM, LABEL_H_MM, undefined, 'FAST');
  pdf.save(`${safeFileName(device.seri_no)}.pdf`);
}
