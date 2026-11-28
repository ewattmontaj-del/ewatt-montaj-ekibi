/**
 * Cihaz Sicili raporunu tek kaynaktan üretir.
 *
 * Aynı SVG sayfaları hem önizleme modalında hem PDF/canvas çıktısında
 * kullanılır; böylece ekranda görülen rapor ile indirilen/yazdırılan belge
 * birebir aynıdır. Türkçe karakterler ve logo SVG üzerinden çizilir.
 */
import { jsPDF } from 'jspdf';
import type { SerialLookupResult } from './stokApi';
import type { ServiceHistoryEntry, ServiceHistorySummary } from './serviceHistory';
import { formatStokDurumu } from './stokDurumu';
import type { StokCihaz } from './types';
import { formatDate } from './ui';
import { formatDateTimeTR } from '../utils/dateFormat';
import { EWATT_LOGO_SRC } from '../lib/brand';

const SVG_NS = 'http://www.w3.org/2000/svg';
const A4_W = 210;
const A4_H = 297;
const DPI = 150;
const CANVAS_W = Math.round((A4_W / 25.4) * DPI);
const CANVAS_H = Math.round((A4_H / 25.4) * DPI);
const LOGO_PATH = EWATT_LOGO_SRC;
const TRANSPARENT_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

export interface CihazSiciliPdfData {
  device: StokCihaz;
  info: SerialLookupResult | null;
  history: ServiceHistorySummary | null;
}

/** Önizleme, yazdırma ve PDF indirme için kullanılan ortak rapor verisi. */
export interface CihazSiciliRapor {
  seriNo: string;
  olusturmaZamani: string;
  pages: string[];
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

let logoPromise: Promise<string> | null = null;
function loadLogoDataUrl(): Promise<string> {
  if (!logoPromise) {
    logoPromise = (async () => {
      try {
        const response = await fetch(new URL(LOGO_PATH, window.location.href).href);
        if (!response.ok) return TRANSPARENT_PNG;
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Logo okunamadı.'));
          reader.readAsDataURL(blob);
        });
        if (dataUrl.startsWith('data:image/')) return dataUrl;
      } catch {
        // Logo yüklenemezse şeffaf görselle devam et.
      }
      return TRANSPARENT_PNG;
    })().catch((error) => {
      logoPromise = null;
      throw error;
    });
  }
  return logoPromise;
}

function safeFileName(serial: string): string {
  return serial.replace(/[^A-Za-z0-9_-]+/g, '_') || 'cihaz-sicili';
}

function wrapLines(value: unknown, maxChars: number, maxLines?: number): string[] {
  const text = String(value ?? '').trim() || '—';
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';

  for (const kelime of words) {
    let word = kelime;
    while (word.length > maxChars) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, maxChars));
      word = word.slice(maxChars);
    }
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  if (lines.length === 0) lines.push('—');

  // Çok uzun serbest metinler tek sayfayı taşırmasın; son satır üç nokta ile
  // işaretlenir. Normal kayıtlarda kırpma yapılmaz.
  if (maxLines && lines.length > maxLines) {
    const kisaltildi = lines.slice(0, maxLines);
    const son = kisaltildi[kisaltildi.length - 1];
    kisaltildi[kisaltildi.length - 1] = `${son.slice(0, Math.max(0, maxChars - 1))}…`;
    return kisaltildi;
  }
  return lines;
}

function textBlock(
  lines: string[],
  x: number,
  y: number,
  fontSize: number,
  lineHeight: number,
  weight = '600',
  fill = '#0b1f3a'
): string {
  const tspans = lines
    .map(
      (line, index) =>
        `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`
    )
    .join('');
  return `<text x="${x}" y="${y}" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${tspans}</text>`;
}

function label(x: number, y: number, text: string): string {
  return `<text x="${x}" y="${y}" font-size="3" font-weight="800" fill="#5b6b80" letter-spacing="0.25">${escapeXml(text)}</text>`;
}

function field(
  x: number,
  y: number,
  name: string,
  value: unknown,
  maxChars: number,
  fontWeight = '800'
): string {
  return (
    label(x, y, name) +
    textBlock(wrapLines(value, maxChars), x, y + 4.2, 4.2, 4, fontWeight)
  );
}

function identityValues(data: CihazSiciliPdfData) {
  const { device, info, history } = data;
  const sonServis = history?.kayitlar[history.kayitlar.length - 1] || null;
  const seriNo = info?.seriNo || device.seri_no || '—';
  const model =
    info?.modelAdi ||
    [device.stok_models?.kisa_ad, device.stok_models?.tam_ad].filter(Boolean).join(' · ') ||
    '—';
  const uretim = formatDate(device.uretim_tarihi);
  const cikis = formatDate(info?.cikisTarihi);
  const tarih = cikis !== '—' ? cikis : uretim;
  const fisNo = info?.fisNo || device.fatura_no || '—';
  const musteri =
    info?.musteriAdi ||
    device.musteri_adi ||
    sonServis?.customerName ||
    sonServis?.fullName ||
    '—';
  const durum = formatStokDurumu(info?.durum || device.durum);
  return { seriNo, model, tarih, fisNo, musteri, durum };
}

function headerMarkup(
  data: CihazSiciliPdfData,
  logo: string,
  olusturmaZamani: string
): string {
  const { seriNo, fisNo } = identityValues(data);
  return `<header>
    <image href="${escapeXml(logo)}" x="14" y="9" width="20" height="20" preserveAspectRatio="xMidYMid meet" />
    <text x="38" y="16.6" font-size="7.2" font-weight="900" letter-spacing="0.15" fill="#0b1f3a">EWATT <tspan fill="#8FD3FF">|</tspan> STK <tspan fill="#3fb833">•</tspan> MFG <tspan fill="#1e90e8">•</tspan> SRV</text>
    <text x="38" y="22.6" font-size="3.8" font-weight="700" letter-spacing="0.35" fill="#5b6b80">Cihaz Sicil &amp; Teknik Servis Geçmişi Belgesi</text>

    <rect x="126" y="9" width="70" height="28" rx="2" fill="#fafcff" stroke="#cfdceb" />
    <rect x="126" y="9" width="70" height="6.5" rx="2" fill="#1e90e8" />
    <text x="161" y="13.6" text-anchor="middle" font-size="4.2" font-weight="900" letter-spacing="0.3" fill="#ffffff">CİHAZ SİCİL RAPORU</text>
    ${label(130, 18.3, 'SERİ NO')}
    ${textBlock(wrapLines(seriNo, 40), 130, 21.2, 3.4, 3.2, '800')}
    ${label(130, 24.5, 'FİŞ NO')}
    ${textBlock(wrapLines(fisNo, 40), 130, 27.4, 3.4, 3.2, '800')}
    ${label(130, 30.7, 'TARİH / SAAT')}
    ${textBlock([olusturmaZamani], 130, 33.6, 3.4, 3.2, '700')}
  </header>
  <rect x="14" y="40" width="84" height="1.6" rx="0.8" fill="#3fb833" />
  <rect x="98" y="40" width="98" height="1.6" rx="0.8" fill="#1e90e8" />`;
}

function identityCardMarkup(data: CihazSiciliPdfData): string {
  const { seriNo, model, tarih, fisNo, musteri, durum } = identityValues(data);
  return `<rect x="14" y="46" width="182" height="49" rx="3" fill="#fafcff" stroke="#cfdceb" />
    <rect x="14" y="46" width="182" height="1.6" rx="0.8" fill="#3fb833" />
    <text x="18" y="52.5" font-size="4" font-weight="900" fill="#1e90e8" letter-spacing="0.4">CİHAZ KİMLİK KARTI</text>
    ${field(18, 58, 'Seri No', seriNo, 40)}
    ${field(108, 58, 'Marka / Model', model, 40)}
    ${field(18, 71, 'Üretim / Çıkış Tarihi', tarih, 40)}
    ${field(108, 71, 'Fiş No', fisNo, 40)}
    ${field(18, 84, 'Güncel Müşteri', musteri, 40)}
    ${field(108, 84, 'Stok Durumu', durum, 40)}`;
}

function summaryMarkup(data: CihazSiciliPdfData): string {
  const h = data.history;
  const sonGelis = h?.sonGelis ? formatDate(h.sonGelis) : '—';
  const columns: Array<[number, string, string]> = [
    [18, 'TOPLAM SERVİS', String(h?.toplam || 0)],
    [60, 'TAMAMLANAN', String(h?.tamamlanan || 0)],
    [104, 'AÇIK KAYIT', String(h?.acik || 0)],
    [148, 'SON GELİŞ', sonGelis],
  ];
  return `<rect x="14" y="101" width="182" height="19" rx="2.5" fill="#fafcff" stroke="#cfdceb" />
    <text x="18" y="107" font-size="3" font-weight="800" fill="#5b6b80" letter-spacing="0.3">SERVİS ÖZETİ</text>
    ${columns
      .map(
        ([x, name, value]) =>
          `${label(x, 112, name)}<text x="${x}" y="118" font-size="4.8" font-weight="900" fill="#0b1f3a">${escapeXml(value)}</text>`
      )
      .join('')}`;
}

interface Card {
  markup: string;
  height: number;
}

function serviceCard(entry: ServiceHistoryEntry, index: number, y: number): Card {
  const complaintLines = wrapLines(entry.complaint || '—', 96, 16);
  const partsLines = wrapLines(entry.replacedParts || '—', 96, 16);
  const personLines = wrapLines(entry.technician || '—', 96, 16);
  const lineHeight = 3.5;
  const dateText = `${formatDate(entry.receivedDate)} → ${
    entry.deliveredDate ? formatDate(entry.deliveredDate) : 'Henüz teslim edilmedi'
  }`;
  const status = entry.statusLabel || (entry.tamamlandi ? 'Teslim Edildi' : 'Serviste');
  const statusBg = entry.tamamlandi ? '#dcfce7' : '#fef3c7';
  const statusFg = entry.tamamlandi ? '#166534' : '#b45309';

  const headerY = y + 5.5;
  const dateLabelY = y + 11.5;
  const dateValueY = dateLabelY + 3.8;
  const complaintLabelY = dateValueY + 4.5;
  const complaintValueY = complaintLabelY + 3.6;
  const partsLabelY = complaintValueY + complaintLines.length * lineHeight + 2.8;
  const partsValueY = partsLabelY + 3.6;
  const personLabelY = partsValueY + partsLines.length * lineHeight + 2.8;
  const personValueY = personLabelY + 3.6;
  const height = personValueY + personLines.length * lineHeight + 4 - y;

  const markup = `<rect x="14" y="${y}" width="182" height="${height}" rx="2.5" fill="#ffffff" stroke="#cfdceb" />
    <rect x="14" y="${y}" width="1.6" height="${height}" fill="#3fb833" />
    <text x="19" y="${headerY}" font-size="4" font-weight="900" fill="#0b1f3a">#${index + 1} · ${escapeXml(
    entry.trackingCode || '—'
  )}</text>
    <rect x="158" y="${y + 2.2}" width="34" height="5.6" rx="2.8" fill="${statusBg}" />
    <text x="175" y="${y + 6}" text-anchor="middle" font-size="3.2" font-weight="800" fill="${statusFg}">${escapeXml(
    status
  )}</text>
    ${label(19, dateLabelY, 'GELİŞ VE TESLİM TARİHİ')}
    ${textBlock([dateText], 19, dateValueY, 3.8, 3.8, '800')}
    ${label(19, complaintLabelY, 'ARIZA / ŞİKAYET NOTU')}
    ${textBlock(complaintLines, 19, complaintValueY, 3.6, lineHeight)}
    ${label(19, partsLabelY, 'YAPILAN İŞLEMLER / DEĞİŞEN PARÇALAR')}
    ${textBlock(partsLines, 19, partsValueY, 3.6, lineHeight)}
    ${label(19, personLabelY, 'İŞLEMİ YAPAN / TESLİM EDEN PERSONEL')}
    ${textBlock(personLines, 19, personValueY, 3.6, lineHeight)}`;

  return { markup, height };
}

function pageMarkup(
  data: CihazSiciliPdfData,
  logo: string,
  olusturmaZamani: string,
  cards: string[],
  pageIndex: number,
  totalPages: number
): string {
  const { seriNo } = identityValues(data);
  const body =
    pageIndex === 0
      ? `${identityCardMarkup(data)}
         ${summaryMarkup(data)}
         <text x="14" y="127" font-size="4.4" font-weight="900" fill="#1e90e8" letter-spacing="0.4">KRONOLOJİK SERVİS GEÇMİŞİ</text>
         ${
           cards.length > 0
             ? cards.join('')
             : `<rect x="14" y="134" width="182" height="16" rx="2.5" fill="#dcfce7" stroke="#bbf7d0" />
                <text x="18" y="144" font-size="4.2" font-weight="800" fill="#166534">İlk Kez / Henüz teknik servis kaydı bulunmuyor.</text>`
         }`
      : `<text x="14" y="46" font-size="4.4" font-weight="900" fill="#1e90e8" letter-spacing="0.4">KRONOLOJİK SERVİS GEÇMİŞİ (DEVAM)</text>
         ${cards.join('')}`;

  return `<svg xmlns="${SVG_NS}" width="${A4_W}mm" height="${A4_H}mm" viewBox="0 0 ${A4_W} ${A4_H}" font-family="Arial, Helvetica, sans-serif">
    <rect x="0" y="0" width="${A4_W}" height="${A4_H}" fill="#ffffff" />
    ${headerMarkup(data, logo, olusturmaZamani)}
    ${body}
    <line x1="14" y1="280" x2="196" y2="280" stroke="#3fb833" stroke-width="0.8" />
    <text x="14" y="286" font-size="3.35" fill="#41546d">${escapeXml(
      `Belge doğrulama: EWATT | STK • MFG • SRV · ${seriNo}`
    )}</text>
    <text x="196" y="286" text-anchor="end" font-size="3.35" font-weight="800" fill="#41546d">Sayfa ${
      pageIndex + 1
    } / ${totalPages}</text>
  </svg>`;
}

function buildPages(
  data: CihazSiciliPdfData,
  logo: string,
  olusturmaZamani: string
): string[] {
  const pageCards: string[][] = [];
  let cards: string[] = [];
  let y = 134;

  for (const [index, entry] of (data.history?.kayitlar || []).entries()) {
    let card = serviceCard(entry, index, y);
    // İlk sayfa üst bilgi kartlarıyla başlar; taşan kayıtlar yeni sayfaya
    // geçer. Kart yüksekliği üst sınırlandırıldığı için boş sayfa oluşmaz.
    if (y + card.height > 274 && cards.length > 0) {
      pageCards.push(cards);
      cards = [];
      y = 48;
      card = serviceCard(entry, index, y);
    }
    cards.push(card.markup);
    y += card.height + 3;
  }
  pageCards.push(cards);

  return pageCards.map((sayfaKartlari, index) =>
    pageMarkup(data, logo, olusturmaZamani, sayfaKartlari, index, pageCards.length)
  );
}

/** Önizleme ve PDF için aynı A4 sayfalarını üretir. */
export async function buildCihazSiciliRapor(
  data: CihazSiciliPdfData,
  logoDataUrl?: string
): Promise<CihazSiciliRapor> {
  const seriNo = data.info?.seriNo || data.device.seri_no || '';
  if (!seriNo) throw new Error('Seri numarası bulunamadı.');

  const logo = logoDataUrl ?? (await loadLogoDataUrl());
  const olusturmaZamani = formatDateTimeTR(new Date());
  return {
    seriNo,
    olusturmaZamani,
    pages: buildPages(data, logo, olusturmaZamani),
  };
}

async function svgToCanvas(svg: string): Promise<HTMLCanvasElement> {
  const image = new Image();
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Sicil raporu görseli oluşturulamadı.'));
    image.src = src;
  });

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas bağlamı alınamadı.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.drawImage(image, 0, 0, CANVAS_W, CANVAS_H);
  return canvas;
}

/** Hazırlanmış raporu A4 PDF olarak indirir; dosya adı seri numarasına göre oluşur. */
export async function downloadCihazSiciliPdfRapor(rapor: CihazSiciliRapor): Promise<void> {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  for (let index = 0; index < rapor.pages.length; index += 1) {
    const canvas = await svgToCanvas(rapor.pages[index]);
    if (index > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, A4_W, A4_H, undefined, 'FAST');
  }

  pdf.save(`${safeFileName(rapor.seriNo)}-Cihaz-Sicili.pdf`);
}

/** Yazdırma belgesinin saf A4 HTML karşılığı (test edilebilir tek kaynak). */
export function buildCihazSiciliPrintHtml(rapor: CihazSiciliRapor): string {
  const sayfalar = rapor.pages
    .map((sayfa) => `<section class="sicil-page">${sayfa}</section>`)
    .join('');

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Cihaz Sicil Raporu · ${escapeXml(rapor.seriNo)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .sicil-page {
      width: 210mm;
      height: 297mm;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .sicil-page:last-child { page-break-after: auto; break-after: auto; }
    .sicil-page svg { display: block; width: 210mm; height: 297mm; }
  </style>
</head>
<body>${sayfalar}</body>
</html>`;
}

/**
 * Raporu yalnızca A4 sayfalarını içeren izole bir iframe'den yazdırır.
 * Ana uygulama, modal çerçevesi ve düğmeler yazıcıya gönderilmez; çıktı
 * önizlemede görülen SVG sayfalarıyla birebir aynıdır.
 */
export function printCihazSiciliRapor(rapor: CihazSiciliRapor): boolean {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('title', 'Cihaz Sicil Raporu');
  iframe.style.cssText =
    'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(iframe);

  const hedefPencere = iframe.contentWindow;
  const hedefBelge = hedefPencere?.document;
  if (!hedefPencere || !hedefBelge) {
    iframe.remove();
    return false;
  }

  hedefBelge.open();
  hedefBelge.write(buildCihazSiciliPrintHtml(rapor));
  hedefBelge.close();

  const temizle = () => iframe.remove();
  hedefPencere.addEventListener('afterprint', temizle, { once: true });
  window.setTimeout(temizle, 30000);
  window.setTimeout(() => {
    hedefPencere.focus();
    hedefPencere.print();
  }, 50);
  return true;
}

/** Geriye dönük uyumluluk için tek adımda rapor üretip indirir. */
export async function downloadCihazSiciliPdf(data: CihazSiciliPdfData): Promise<void> {
  const rapor = await buildCihazSiciliRapor(data);
  await downloadCihazSiciliPdfRapor(rapor);
}
