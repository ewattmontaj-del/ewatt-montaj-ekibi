// Cihaz detayındaki barkod görünümü için dahili Code 128-B çizici.
// 30x15 mm ürün ve 60x40 mm koli etiketleri etiketSablonlari.ts üzerinden üretilir.
import React from 'react';
import { buildLabelPrintHtml } from './ewattLabel';
import {
  KOLI_ETIKET_GENISLIK_MM,
  KOLI_ETIKET_YUKSEKLIK_MM,
  buildKoliEtiketiSvg,
  ewattLogoUrl,
} from './etiketSablonlari';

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

export interface PrintableDevice {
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

/** 60×40 mm etiketler için ortak yazdırma CSS'i. Her etiket tek sayfadır. */
function deviceLabel60Css(): string {
  return `
    *, *::before, *::after { box-sizing: border-box; }
    @page { size: ${KOLI_ETIKET_GENISLIK_MM}mm ${KOLI_ETIKET_YUKSEKLIK_MM}mm; margin: 0; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${KOLI_ETIKET_GENISLIK_MM}mm;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .label {
      width: ${KOLI_ETIKET_GENISLIK_MM}mm;
      height: ${KOLI_ETIKET_YUKSEKLIK_MM}mm;
      overflow: hidden;
      break-after: page;
      page-break-after: always;
    }
    .label:last-child { break-after: auto; page-break-after: auto; }
    .label svg { display: block; width: ${KOLI_ETIKET_GENISLIK_MM}mm; height: ${KOLI_ETIKET_YUKSEKLIK_MM}mm; }
  `;
}

/**
 * 60×40 mm EWatt koli etiketlerini yeni pencerede yazdırır.
 * Her seri numarası için tam olarak bir QR'lı sayfa üretilir.
 */
export async function printDeviceLabels60x40(devices: PrintableDevice[]): Promise<boolean> {
  const list = devices.filter((device) => device.seri_no);
  if (list.length === 0) return false;

  const win = window.open('', '_blank', 'width=720,height=560');
  if (!win) return false;

  // Logo Base64 gömülüdür; QR kodları da SVG içine gömülüdür, ağ isteği yoktur.
  const logo = ewattLogoUrl();
  const labels = list
    .map((device) => `<div class="label">${buildKoliEtiketiSvg(device, logo)}</div>`)
    .join('');

  try {
    win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>EWatt · Koli Etiketleri 60x40 mm (${list.length})</title>
  <style>${deviceLabel60Css()}</style>
</head>
<body>
  ${labels}
</body>
</html>`);
    win.document.close();
    win.focus();
    await waitForPrintAssets(win);
    win.print();
    return true;
  } catch {
    return false;
  }
}

/**
 * Yazdırmadan önce popup belgesini, `<img>` ve SVG `<image>` kaynaklarını
 * (logo + QR) decode edilene kadar bekler. Gömülü Base64 logo sayesinde bu
 * bekleme ağ gecikmesi içermez; yine de ilk baskıda boş logo oluşmaz.
 */
async function waitForPrintAssets(win: Window): Promise<void> {
  if (win.document.readyState !== 'complete') {
    await new Promise<void>((resolve) => {
      let bitti = false;
      const bitir = () => {
        if (bitti) return;
        bitti = true;
        win.removeEventListener('load', bitir);
        resolve();
      };
      win.addEventListener('load', bitir, { once: true });
      window.setTimeout(bitir, 2000);
    });
  }

  const imgPromises = Array.from(win.document.images).map((img) =>
    img.complete
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          let bitti = false;
          const bitir = () => {
            if (bitti) return;
            bitti = true;
            img.removeEventListener('load', bitir);
            img.removeEventListener('error', bitir);
            resolve();
          };
          img.addEventListener('load', bitir, { once: true });
          img.addEventListener('error', bitir, { once: true });
          window.setTimeout(bitir, 2000);
        })
  );

  const svgPromises = Array.from(win.document.querySelectorAll('image'))
    .map((node) => {
      const image = node as SVGImageElement;
      return (
        image.getAttribute('href') ||
        image.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
        ''
      );
    })
    .filter(Boolean)
    .map(
      (src) =>
        new Promise<void>((resolve) => {
          let bitti = false;
          const bitir = () => {
            if (bitti) return;
            bitti = true;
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
    );

  await Promise.all([...imgPromises, ...svgPromises]);

  try {
    await win.document.fonts?.ready;
  } catch {
    // FontFaceSet desteklenmiyorsa yazdırma yine de devam eder.
  }

  // Gizli/arkaplan popup'ta rAF askıda kalabildiği için görünür ana pencere kullanılır.
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
}

/**
 * Müşteriye çıkışta/Cihazlar ekranında kullanılan 30x15 mm ürün etiketleri.
 * Logo Base64 gömülüdür; print() ancak tüm görseller decode edildikten sonra çağrılır.
 */
export async function printSmallDeviceLabels(
  devices: Array<PrintableDevice | string>
): Promise<boolean> {
  const list = devices
    .map((device) =>
      typeof device === 'string'
        ? { seri_no: String(device || '').trim() }
        : { ...device, seri_no: String(device.seri_no || '').trim() }
    )
    .filter((device) => device.seri_no);
  if (list.length === 0) return false;

  // Popup kullanıcı tıklamasıyla açılır; logo Base64 olduğu için ağ beklemesi yoktur.
  const win = window.open('', '_blank', 'width=420,height=240');
  if (!win) return false;

  let html: string;
  try {
    html = await buildLabelPrintHtml(list);
  } catch {
    win.close();
    return false;
  }

  try {
    win.document.write(html);
    win.document.close();
    win.focus();
    await waitForPrintAssets(win);
    win.print();
    return true;
  } catch {
    win.close();
    return false;
  }
}
