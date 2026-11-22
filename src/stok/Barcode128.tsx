// Code 128-B barkod üretici (harici kütüphane yok).
// Seri numaraları EWA-... biçiminde olduğu için Code 128-B yeterlidir.
import React from 'react';

const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export interface BarcodeBar {
  x: number;
  w: number;
}

export function encodeCode128B(value: string): { bars: BarcodeBar[]; totalModules: number } {
  const safe = Array.from(value || '')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');

  const codes: number[] = [104]; // START B
  for (const ch of safe) codes.push(ch.charCodeAt(0) - 32);

  let checksum = 104;
  for (let i = 1; i < codes.length; i += 1) checksum += codes[i] * i;
  codes.push(checksum % 103);
  codes.push(106); // STOP

  const quiet = 10;
  let x = quiet;
  const bars: BarcodeBar[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || CODE128_PATTERNS[0];
    let isBar = true;
    for (const digit of pattern) {
      const w = Number(digit);
      if (isBar) bars.push({ x, w });
      x += w;
      isBar = !isBar;
    }
  }

  return { bars, totalModules: x + quiet };
}

function escapeXml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Yazdırma / harici kullanım için barkodu SVG metni olarak döndürür. */
export function barcode128Svg(
  value: string,
  options?: { height?: number; showText?: boolean; preserveAspectRatio?: string }
): string {
  const { bars, totalModules } = encodeCode128B(value);
  const height = options?.height ?? 80;
  const textHeight = options?.showText === false ? 0 : 16;
  const aspectRatio = options?.preserveAspectRatio
    ? ` preserveAspectRatio="${escapeXml(options.preserveAspectRatio)}"`
    : '';
  const rects = bars
    .map((bar) => `<rect x="${bar.x}" y="0" width="${bar.w}" height="${height}" fill="#000000"/>`)
    .join('');
  const text =
    textHeight > 0
      ? `<text x="${totalModules / 2}" y="${height + 12}" font-family="monospace" font-size="11" text-anchor="middle" fill="#000000">${escapeXml(
          value
        )}</text>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${
    height + textHeight
  }" width="${totalModules * 2}" height="${(height + textHeight) * 2}"${aspectRatio} shape-rendering="crispEdges"><rect width="${totalModules}" height="${
    height + textHeight
  }" fill="#ffffff"/>${rects}${text}</svg>`;
}

export const Barcode128: React.FC<{
  value: string;
  height?: number;
  className?: string;
  maxWidth?: number;
}> = ({ value, height = 80, className, maxWidth = 380 }) => {
  const { bars, totalModules } = encodeCode128B(value);

  return (
    <svg
      viewBox={`0 0 ${totalModules} ${height}`}
      className={className}
      style={{ width: '100%', maxWidth, height: 'auto', display: 'block' }}
      role="img"
      aria-label={`Barkod: ${value}`}
    >
      <rect width={totalModules} height={height} fill="#ffffff" />
      {bars.map((bar, index) => (
        <rect key={index} x={bar.x} y={0} width={bar.w} height={height} fill="#000000" />
      ))}
    </svg>
  );
};

function escapeHtml(value: string): string {
  return escapeXml(value);
}

export interface PrintableDevice {
  seri_no: string;
  model?: string | null;
  renk?: string | null;
  uretim_tarihi?: string | null;
}

/** Cihaz etiketini yeni pencerede yazdırır. Popup engellenirse false döner. */
export function printDeviceLabel(device: PrintableDevice): boolean {
  const win = window.open('', '_blank', 'width=680,height=760');
  if (!win) return false;

  const barcode = barcode128Svg(device.seri_no, { height: 90, showText: true });
  const date = device.uretim_tarihi
    ? new Date(device.uretim_tarihi).toLocaleDateString('tr-TR')
    : '';

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(device.seri_no)} · EWatt Cihaz Etiketi</title>
  <style>
    @page { size: 90mm 60mm; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 10mm;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      background: #fff;
    }
    .label {
      width: 70mm;
      border: 1.5px solid #0f172a;
      border-radius: 4mm;
      padding: 4mm;
      text-align: center;
    }
    .brand { font-size: 13pt; font-weight: 900; letter-spacing: 1px; margin: 0; }
    .sub { font-size: 7pt; color: #475569; margin: 1mm 0 3mm; letter-spacing: 1.5px; }
    .model { font-size: 11pt; font-weight: 800; margin: 0 0 1mm; }
    .meta { font-size: 8pt; color: #334155; margin: 0 0 2mm; }
    .barcode { margin: 2mm 0 0; }
    .barcode svg { width: 100%; height: auto; }
    .serial { font-family: monospace; font-size: 9pt; font-weight: 700; letter-spacing: 0.5px; margin-top: 1mm; }
  </style>
</head>
<body>
  <div class="label">
    <p class="brand">EWatt</p>
    <p class="sub">ŞARJ CİHAZI</p>
    <p class="model">${escapeHtml(device.model || '')}</p>
    <p class="meta">${device.renk ? `Renk: ${escapeHtml(device.renk)}` : ''}${
    device.renk && date ? ' · ' : ''
  }${date ? `Üretim: ${date}` : ''}</p>
    <div class="barcode">${barcode}</div>
    <div class="serial">${escapeHtml(device.seri_no)}</div>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`);
  win.document.close();
  win.focus();
  return true;
}

/**
 * Birden fazla cihaz etiketini tek yazdırma sayfasında açar.
 * Müşteriye cihaz çıkışında "Etiket bas" seçildiğinde kullanılır; her etiket ayrı sayfaya basılır.
 */
export function printDeviceLabels(devices: PrintableDevice[]): boolean {
  const list = devices.filter((device) => device.seri_no);
  if (list.length === 0) return false;

  const win = window.open('', '_blank', 'width=900,height=800');
  if (!win) return false;

  const labels = list
    .map((device) => {
      const barcode = barcode128Svg(device.seri_no, { height: 90, showText: true });
      const date = device.uretim_tarihi
        ? new Date(device.uretim_tarihi).toLocaleDateString('tr-TR')
        : '';

      return `<div class="label">
    <p class="brand">EWatt</p>
    <p class="sub">ŞARJ CİHAZI</p>
    <p class="model">${escapeHtml(device.model || '')}</p>
    <p class="meta">${device.renk ? `Renk: ${escapeHtml(device.renk)}` : ''}${
        device.renk && date ? ' · ' : ''
      }${date ? `Üretim: ${date}` : ''}</p>
    <div class="barcode">${barcode}</div>
    <div class="serial">${escapeHtml(device.seri_no)}</div>
  </div>`;
    })
    .join('');

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt · Toplu Cihaz Etiketleri (${list.length})</title>
  <style>
    @page { size: 90mm 60mm; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      background: #fff;
    }
    .label {
      width: 82mm;
      border: 1.5px solid #0f172a;
      border-radius: 4mm;
      padding: 4mm;
      text-align: center;
      page-break-after: always;
      break-after: page;
    }
    .label:last-child { page-break-after: auto; break-after: auto; }
    .brand { font-size: 13pt; font-weight: 900; letter-spacing: 1px; margin: 0; }
    .sub { font-size: 7pt; color: #475569; margin: 1mm 0 3mm; letter-spacing: 1.5px; }
    .model { font-size: 11pt; font-weight: 800; margin: 0 0 1mm; }
    .meta { font-size: 8pt; color: #334155; margin: 0 0 2mm; }
    .barcode { margin: 2mm 0 0; }
    .barcode svg { width: 100%; height: auto; }
    .serial { font-family: monospace; font-size: 9pt; font-weight: 700; letter-spacing: 0.5px; margin-top: 1mm; }
  </style>
</head>
<body>
  ${labels}
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`);
  win.document.close();
  win.focus();
  return true;
}

/**
 * Müşteriye çıkışta cihaz üzerine yapıştırılacak 50x20 mm küçük etiketleri açar.
 * Her seri kendi 50x20 sayfasında basılır: solda logo + EWATT MONTAJ EKİBİ,
 * ortada ayırıcı çizgi, sağda seri numarası ve Code 128 barkod.
 */
export function printSmallDeviceLabels(seriler: string[]): boolean {
  const list = seriler.map((seri) => String(seri || '').trim()).filter(Boolean);
  if (list.length === 0) return false;

  const win = window.open('', '_blank', 'width=420,height=240');
  if (!win) return false;

  // Yazdırma penceresi boş bir sayfa olduğu için logo mutlak URL ile gömülür.
  const logoUrl = escapeHtml(new URL('/logo.png', window.location.href).href);

  const labels = list
    .map((seri) => {
      const barcode = barcode128Svg(seri, {
        height: 28,
        showText: false,
        preserveAspectRatio: 'none',
      });
      return `<div class="label">
    <div class="left">
      <img class="logo" src="${logoUrl}" alt="EWatt" />
      <span class="brand">EWATT MONTAJ EKİBİ</span>
    </div>
    <div class="divider"></div>
    <div class="right">
      <div class="serial">${escapeHtml(seri)}</div>
      <div class="barcode">${barcode}</div>
    </div>
  </div>`;
    })
    .join('');

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt · Küçük Cihaz Etiketleri (${list.length})</title>
  <style>
    @page { size: 50mm 20mm; margin: 0; }
    html, body {
      width: 50mm;
      height: 20mm;
      margin: 0;
      padding: 0;
      background: #fff;
    }
    .label {
      width: 50mm;
      height: 20mm;
      box-sizing: border-box;
      padding: 1mm;
      display: flex;
      align-items: stretch;
      background: #fff;
      border: 0;
      border-radius: 0;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .label:last-of-type { page-break-after: auto; break-after: auto; }
    .left {
      width: 30%;
      flex: 0 0 30%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.5mm;
      overflow: hidden;
    }
    .logo {
      display: block;
      width: 12mm;
      height: 11mm;
      max-width: 12mm;
      max-height: 11mm;
      object-fit: contain;
      margin: 0 auto;
    }
    .brand {
      display: block;
      width: 95%;
      max-width: 95%;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 4pt;
      font-weight: 700;
      letter-spacing: 0;
      color: #333;
      line-height: 1.1;
      text-align: center;
      margin: 0 auto;
      white-space: nowrap;
      transform: scaleX(0.88);
      transform-origin: center center;
    }
    .divider {
      width: 0.3mm;
      flex: 0 0 0.3mm;
      margin: 0 0.5mm;
      background: #333;
    }
    .right {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: stretch;
    }
    .serial {
      font-family: 'Courier New', monospace;
      font-size: 7pt;
      font-weight: 700;
      color: #111;
      line-height: 1.1;
      white-space: nowrap;
      max-width: 100%;
      overflow: hidden;
      margin-bottom: 0.6mm;
    }
    .barcode {
      width: 90%;
      max-width: 90%;
      height: 8mm;
    }
    .barcode svg {
      display: block;
      width: 100%;
      height: 100%;
    }
  </style>
</head>
<body>
  ${labels}
  <script>
    // Uzun seri numaralarında son hane kesilmesin: font, sığana kadar küçülür.
    (function () {
      document.querySelectorAll('.serial').forEach(function (el) {
        var size = 7;
        el.style.fontSize = size + 'pt';
        while (el.scrollWidth > el.clientWidth && size > 2) {
          size -= 0.25;
          el.style.fontSize = size + 'pt';
        }
      });
    })();
  </script>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`);
  win.document.close();
  win.focus();
  return true;
}
