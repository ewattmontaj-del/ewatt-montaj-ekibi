// Büyük etiketler ve detay görünümü için dahili Code 128-B çizici.
// 30x10 mm ürün etiketi gerçek JsBarcode çıktısıyla ewattLabel.ts üzerinden üretilir.
import React from 'react';
import { buildLabelPrintHtml } from './ewattLabel';
import { formatDateTR } from '../utils/dateFormat';

/** USB lazer okuyucu ve telefon kamerası için kalınlaştırılmış modül genişliği. */
export const BARCODE_MODULE_PX = 2;
/** İstenen asgari beyaz sessiz bölge; Code 128 için 10 modül kuralı da sağlanır. */
export const BARCODE_MIN_QUIET_ZONE_PX = 14;
const CODE128_QUIET_MODULES = 10;
export const BARCODE_QUIET_ZONE_PX = Math.max(
  BARCODE_MIN_QUIET_ZONE_PX,
  CODE128_QUIET_MODULES * BARCODE_MODULE_PX
);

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

export function encodeCode128B(value: string): {
  bars: BarcodeBar[];
  /** Modül cinsinden toplam genişlik (override / uyumluluk için korunur). */
  totalModules: number;
  /** SVG/viewBox için piksel cinsinden toplam genişlik (sessiz bölgeler dahil). */
  totalWidth: number;
  quietZone: number;
} {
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

  const quiet = BARCODE_QUIET_ZONE_PX;
  let moduleX = 0;
  let x = quiet;
  const bars: BarcodeBar[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || CODE128_PATTERNS[0];
    let isBar = true;
    for (const digit of pattern) {
      const modules = Number(digit);
      const widthPx = modules * BARCODE_MODULE_PX;
      if (isBar) bars.push({ x, w: widthPx });
      x += widthPx;
      moduleX += modules;
      isBar = !isBar;
    }
  }

  return {
    bars,
    totalModules: moduleX + CODE128_QUIET_MODULES,
    totalWidth: x + quiet,
    quietZone: quiet,
  };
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
  const { bars, totalWidth } = encodeCode128B(value);
  const height = options?.height ?? 80;
  const textHeight = options?.showText === false ? 0 : 16;
  const aspectRatio = ` preserveAspectRatio="${escapeXml(
    options?.preserveAspectRatio || 'xMidYMid meet'
  )}"`;
  const rects = bars
    .map((bar) => `<rect x="${bar.x}" y="0" width="${bar.w}" height="${height}" fill="#000000"/>`)
    .join('');
  const text =
    textHeight > 0
      ? `<text x="${totalWidth / 2}" y="${height + 12}" font-family="monospace" font-size="11" text-anchor="middle" fill="#000000">${escapeXml(
          value
        )}</text>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${
    height + textHeight
  }" width="${totalWidth * 2}" height="${(height + textHeight) * 2}"${aspectRatio} style="max-width:100%;height:auto;display:block;" shape-rendering="crispEdges"><rect width="${totalWidth}" height="${
    height + textHeight
  }" fill="#ffffff"/>${rects}${text}</svg>`;
}

export const Barcode128: React.FC<{
  value: string;
  height?: number;
  className?: string;
  maxWidth?: number;
}> = ({ value, height = 80, className, maxWidth = 380 }) => {
  const { bars, totalWidth } = encodeCode128B(value);

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${height}`}
      className={className}
      style={{ width: '100%', maxWidth, height: 'auto', display: 'block' }}
      role="img"
      aria-label={`Barkod: ${value}`}
      preserveAspectRatio="xMidYMid meet"
      shapeRendering="crispEdges"
    >
      <rect width={totalWidth} height={height} fill="#ffffff" />
      {bars.map((bar, index) => (
        <rect
          key={index}
          x={bar.x}
          y={0}
          width={bar.w}
          height={height}
          fill="#000000"
          shapeRendering="crispEdges"
        />
      ))}
    </svg>
  );
};

function escapeHtml(value: string): string {
  return escapeXml(value);
}

/** 90×60 mm gerçek etiket boyutu; kart sayfadan 2 mm içeride kalır. */
const ETIKET_SAYFA_GENISLIGI = '90mm';
const ETIKET_SAYFA_YUKSEKLIGI = '60mm';
/** Sayfa sarmalayıcısı 1 mm pay bırakır; kart 2 mm içeride kalır. */
const ETIKET_SAYFA_SARMAYICI_YUKSEKLIGI = '59mm';
const ETIKET_KART_YUKSEKLIGI = '58mm';

/** Tek veya toplu yazdırma için ortak etiket CSS'i. */
function deviceLabelCss(tekSayfa: boolean): string {
  const sayfaAkisi = tekSayfa
    ? `html, body {
        margin: 0;
        padding: 0;
        height: 100%;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
      }`
    : `html, body {
        margin: 0;
        padding: 0;
        height: auto;
        overflow: visible;
      }`;

  return `
    @page { size: ${ETIKET_SAYFA_GENISLIGI} ${ETIKET_SAYFA_YUKSEKLIGI}; margin: 0 !important; }
    * { box-sizing: border-box; }
    ${sayfaAkisi}
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label-page {
      width: ${ETIKET_SAYFA_GENISLIGI};
      height: ${ETIKET_SAYFA_SARMAYICI_YUKSEKLIGI};
      display: flex;
      align-items: center;
      justify-content: center;
      break-after: page;
      page-break-after: always;
    }
    .label-page:last-child { break-after: auto; page-break-after: auto; }
    .label {
      width: 88mm;
      height: ${ETIKET_KART_YUKSEKLIGI};
      padding: 2.5mm 3mm;
      border: 1pt solid #0f172a;
      border-radius: 3mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .brand { font-size: 12pt; font-weight: 900; letter-spacing: 0.5px; margin: 0; line-height: 1.1; }
    .sub { font-size: 6.5pt; color: #475569; margin: 0.5mm 0 1.5mm; letter-spacing: 1px; line-height: 1.1; }
    .model { font-size: 10pt; font-weight: 800; margin: 0 0 0.5mm; line-height: 1.1; }
    .meta { font-size: 7pt; color: #334155; margin: 0 0 1mm; line-height: 1.1; }
    .barcode { width: 100%; margin: 1mm 0 0; }
    .barcode svg { width: 100%; height: auto; max-height: 27mm; }
    .serial {
      font-family: Consolas, 'Courier New', monospace;
      font-size: 10pt;
      font-weight: 800;
      letter-spacing: 0.4px;
      margin-top: 1mm;
      line-height: 1.1;
    }`;
}

/** Barkodun içinde seri metni basılmaz; tek net satır aşağıda gösterilir. */
function deviceLabelIcerik(device: PrintableDevice): string {
  const barcode = barcode128Svg(device.seri_no, { height: 90, showText: false });
  const date = device.uretim_tarihi ? formatDateTR(device.uretim_tarihi, '') : '';
  const meta = [
    device.renk ? `Renk: ${escapeHtml(device.renk)}` : '',
    date ? `Üretim: ${date}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return `<p class="brand">EWatt</p>
    <p class="sub">ŞARJ CİHAZI</p>
    ${device.model ? `<p class="model">${escapeHtml(device.model)}</p>` : ''}
    ${meta ? `<p class="meta">${meta}</p>` : ''}
    <div class="barcode">${barcode}</div>
    <div class="serial">${escapeHtml(device.seri_no)}</div>`;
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

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(device.seri_no)} · EWatt Cihaz Etiketi</title>
  <style>${deviceLabelCss(true)}</style>
</head>
<body>
  <div class="label-page">
    <div class="label">${deviceLabelIcerik(device)}</div>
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
    .map(
      (device) => `<div class="label-page">
    <div class="label">${deviceLabelIcerik(device)}</div>
  </div>`
    )
    .join('');

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt · Toplu Cihaz Etiketleri (${list.length})</title>
  <style>${deviceLabelCss(false)}</style>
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

/** 60×40 mm EWatt cihaz / koli etiketi sayfa ölçüleri. */
const CIHAZ_ETIKET_GENISLIGI = '60mm';
const CIHAZ_ETIKET_YUKSEKLIGI = '40mm';

export type DeviceLabelTuru = 'cihaz' | 'koli';

/** 60×40 mm etiketler için ortak yazdırma CSS'i. Her etiket tek sayfadır. */
function deviceLabel60Css(): string {
  return `
    *, *::before, *::after { box-sizing: border-box; }
    @page { size: ${CIHAZ_ETIKET_GENISLIGI} ${CIHAZ_ETIKET_YUKSEKLIGI}; margin: 0; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${CIHAZ_ETIKET_GENISLIGI};
      background: #fff;
    }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label {
      width: ${CIHAZ_ETIKET_GENISLIGI};
      height: ${CIHAZ_ETIKET_YUKSEKLIGI};
      padding: 2mm 2.5mm 1.8mm;
      border: 1.2pt solid #0f172a;
      border-radius: 2mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      overflow: hidden;
      break-after: page;
      page-break-after: always;
    }
    .label:last-child { break-after: auto; page-break-after: auto; }
    .brand-row {
      width: 100%;
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 1.5mm;
      line-height: 1;
    }
    .brand { font-size: 15pt; font-weight: 900; letter-spacing: 0.4px; line-height: 1; }
    .tur {
      font-size: 6.2pt;
      font-weight: 800;
      letter-spacing: 0.5px;
      color: #334155;
      text-align: right;
      line-height: 1.05;
      text-transform: uppercase;
    }
    .model {
      width: 100%;
      margin: 0;
      font-size: 9pt;
      font-weight: 800;
      line-height: 1.1;
      text-align: center;
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
    }
    .meta { margin: 0; font-size: 6.5pt; color: #334155; line-height: 1.05; }
    .barcode { width: 100%; margin: 0.4mm 0 0; }
    .barcode svg { width: 100%; height: auto; max-height: 12mm; display: block; }
    .serial {
      font-family: Consolas, 'Courier New', monospace;
      font-size: 11pt;
      font-weight: 800;
      letter-spacing: 0.4px;
      line-height: 1;
    }`;
}

/** 60×40 mm etiketin içeriği. Koli etiketi, cihaz etiketinden yalnızca tür etiketiyle ayrılır. */
function deviceLabel60Icerik(device: PrintableDevice, tur: DeviceLabelTuru): string {
  const barcode = barcode128Svg(device.seri_no, { height: 110, showText: false });
  const date = device.uretim_tarihi ? formatDateTR(device.uretim_tarihi, '') : '';
  const turEtiketi = tur === 'koli' ? 'ŞARJ CİHAZI · KOLİ' : 'ŞARJ CİHAZI';

  return `<div class="brand-row">
      <span class="brand">EWatt</span>
      <span class="tur">${turEtiketi}</span>
    </div>
    <p class="model">${escapeHtml(device.model || '—')}</p>
    <p class="meta">Üretim Tarihi: ${escapeHtml(date || '—')}</p>
    <div class="barcode">${barcode}</div>
    <div class="serial">${escapeHtml(device.seri_no)}</div>`;
}

/**
 * 60×40 mm EWatt cihaz/koli etiketlerini yeni pencerede yazdırır.
 * `turler` sırası korunur; `['cihaz','koli']` her seri için sırayla iki sayfa üretir.
 */
export function printDeviceLabels60x40(
  devices: PrintableDevice[],
  turler: DeviceLabelTuru[] = ['cihaz']
): boolean {
  const list = devices.filter((device) => device.seri_no);
  const siraliTurler: DeviceLabelTuru[] = turler.length > 0 ? turler : ['cihaz'];
  if (list.length === 0) return false;

  const win = window.open('', '_blank', 'width=720,height=560');
  if (!win) return false;

  const labels = list
    .flatMap((device) =>
      siraliTurler.map((tur) => `<div class="label">${deviceLabel60Icerik(device, tur)}</div>`)
    )
    .join('');
  const etiketSayisi = list.length * siraliTurler.length;

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt · 60x40 Cihaz Etiketleri (${etiketSayisi})</title>
  <style>${deviceLabel60Css()}</style>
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

/** Yazdırmadan önce popup içindeki tüm görsellerin decode edilmesini bekler. */
async function waitForPrintAssets(win: Window): Promise<void> {
  const kaynaklar = Array.from(win.document.querySelectorAll('img, image'))
    .map((node) => {
      if (node.tagName.toLowerCase() === 'img') {
        const img = node as HTMLImageElement;
        return img.currentSrc || img.src || '';
      }
      const image = node as SVGImageElement;
      return (
        image.getAttribute('href') ||
        image.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
        ''
      );
    })
    .filter(Boolean);

  await Promise.all(
    kaynaklar.map(
      (src) =>
        new Promise<void>((resolve) => {
          let tamamlandi = false;
          const bitir = () => {
            if (tamamlandi) return;
            tamamlandi = true;
            window.clearTimeout(guvenlik);
            resolve();
          };
          const guvenlik = window.setTimeout(bitir, 2000);
          const probe = new Image();
          probe.onload = bitir;
          probe.onerror = bitir;
          probe.src = src;
          if (probe.complete) bitir();
        })
    )
  );

  // Gizli/arkaplan popup'ta rAF askıda kalabildiği için görünür ana pencere kullanılır.
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
}

/**
 * Müşteriye çıkışta/Cihazlar ekranında kullanılan 30x10 mm ürün etiketleri.
 * Logo data URL olarak gömülür; print() ancak tüm görseller decode edildikten sonra çağrılır.
 */
export async function printSmallDeviceLabels(seriler: string[]): Promise<boolean> {
  const list = seriler.map((seri) => String(seri || '').trim()).filter(Boolean);
  if (list.length === 0) return false;

  // Logo fetch + FileReader ile hazırlanır; window.open sonrası ağ isteği kalmaz.
  let html: string;
  try {
    html = await buildLabelPrintHtml(list);
  } catch {
    return false;
  }

  const win = window.open('', '_blank', 'width=420,height=240');
  if (!win) return false;

  try {
    win.document.write(html);
    win.document.close();
    win.focus();
    await waitForPrintAssets(win);
    win.print();
    return true;
  } catch {
    return false;
  }
}
