// Cihaz etiket yazdirma yardimcilari.
// 30x15 mm urun ve 60x40 mm koli etiketleri QR kod kullanir (etiketSablonlari.ts).
import { buildLabelPrintHtml } from './ewattLabel';
import {
  KOLI_ETIKET_GENISLIK_MM,
  KOLI_ETIKET_YUKSEKLIK_MM,
  buildKoliEtiketiSvg,
  ewattLogoUrl,
} from './etiketSablonlari';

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
    win.document.write(`\uFEFF<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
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
