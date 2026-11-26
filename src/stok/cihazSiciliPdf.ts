/**
 * Cihaz Sicili raporunu kurumsal A4 PDF olarak indirir.
 * SVG üzerinden canvas'a çiziyoruz; böylece Türkçe karakterler ve EWatt
 * logosu jsPDF'nin standart fontlarına bağlı kalmadan doğru görünür.
 */
import { jsPDF } from 'jspdf';
import type { SerialLookupResult } from './stokApi';
import type { ServiceHistoryEntry, ServiceHistorySummary } from './serviceHistory';
import { formatStokDurumu } from './stokDurumu';
import type { StokCihaz } from './types';
import { formatDate } from './ui';

const SVG_NS = 'http://www.w3.org/2000/svg';
const A4_W = 210;
const A4_H = 297;
const DPI = 150;
const CANVAS_W = Math.round((A4_W / 25.4) * DPI);
const CANVAS_H = Math.round((A4_H / 25.4) * DPI);
const LOGO_PATH = '/ewatt-logo.png';
const TRANSPARENT_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

// bayrak, yazdırma fişindeki 24x24 geometriesiyle aynı inline SVG
const FLAG_SVG = `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24">
  <circle cx="12" cy="12" r="12" fill="#E30A17" />
  <circle cx="11.1" cy="12" r="5.85" fill="#FFFFFF" />
  <circle cx="12.9" cy="12" r="4.65" fill="#E30A17" />
  <polygon points="14.63,9.9 15.23,11.55 16.88,11.55 15.53,12.6 16.05,14.1 14.63,13.05 13.2,14.1 13.73,12.6 12.38,11.55 14.03,11.55" fill="#FFFFFF" />
</svg>`;

export interface CihazSiciliPdfData {
  device: StokCihaz;
  info: SerialLookupResult | null;
  history: ServiceHistorySummary | null;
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

function flagHref(): string {
  return `data:image/svg+xml;base64,${utf8ToBase64(FLAG_SVG)}`;
}

let logoPromise: Promise<string> | null = null;
function loadLogoDataUrl(): Promise<string> {
  if (!logoPromise) {
    logoPromise = (async () => {
      for (const path of [LOGO_PATH, '/ewatt-label-logo.png']) {
        try {
          const response = await fetch(new URL(path, window.location.href).href);
          if (!response.ok) continue;
          const blob = await response.blob();
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Logo okunamadı.'));
            reader.readAsDataURL(blob);
          });
          if (dataUrl.startsWith('data:image/')) return dataUrl;
        } catch {
          // sonraki logo adayına geç
        }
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

function wrapLines(value: unknown, maxChars: number): string[] {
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
  return lines.length > 0 ? lines : ['—'];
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
  flag: string,
  pageLabel: string
): string {
  const { seriNo } = identityValues(data);
  return `<header>
    <image href="${escapeXml(logo)}" x="14" y="12" width="22" height="22" preserveAspectRatio="xMidYMid meet" />
    <text x="40" y="20.5" font-size="7.6" font-weight="900" letter-spacing="0.2" fill="#0b1f3a">EWATT</text>
    <image href="${escapeXml(flag)}" x="66" y="14.5" width="3.2" height="3.2" />
    <text x="70.5" y="20.5" font-size="7.6" font-weight="800" letter-spacing="0.2" fill="#0b1f3a">| STK <tspan fill="#3fb833">•</tspan> MFG <tspan fill="#1e90e8">•</tspan> SRV</text>
    <text x="40" y="26.5" font-size="4.1" font-weight="700" letter-spacing="1" fill="#5b6b80">STOK • ÜRETİM • TEKNİK SERVİS</text>
    <rect x="150" y="12" width="46" height="13" rx="2" fill="#1e90e8" />
    <text x="173" y="20.6" text-anchor="middle" font-size="6.2" font-weight="800" fill="#ffffff">CİHAZ SİCİL RAPORU</text>
    <text x="196" y="31" text-anchor="end" font-size="3.6" font-weight="700" fill="#5b6b80">${escapeXml(pageLabel)} · ${escapeXml(seriNo)}</text>
  </header>
  <rect x="14" y="33" width="84" height="1.8" rx="0.9" fill="#3fb833" />
  <rect x="98" y="33" width="98" height="1.8" rx="0.9" fill="#1e90e8" />`;
}

function identityCardMarkup(data: CihazSiciliPdfData): string {
  const { seriNo, model, tarih, fisNo, musteri, durum } = identityValues(data);
  return `<rect x="14" y="44" width="182" height="49" rx="3" fill="#fafcff" stroke="#cfdceb" />
    <rect x="14" y="44" width="182" height="1.6" rx="0.8" fill="#3fb833" />
    <text x="18" y="50.5" font-size="4" font-weight="900" fill="#1e90e8" letter-spacing="0.4">CİHAZ KİMLİK KARTI</text>
    ${field(18, 56, 'Seri No', seriNo, 40)}
    ${field(108, 56, 'Marka / Model', model, 40)}
    ${field(18, 69, 'Üretim / Çıkış Tarihi', tarih, 40)}
    ${field(108, 69, 'Fiş No', fisNo, 40)}
    ${field(18, 82, 'Güncel Müşteri', musteri, 40)}
    ${field(108, 82, 'Stok Durumu', durum, 40)}`;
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
  return `<rect x="14" y="99" width="182" height="19" rx="2.5" fill="#fafcff" stroke="#cfdceb" />
    <text x="18" y="105" font-size="3" font-weight="800" fill="#5b6b80" letter-spacing="0.3">SERVİS ÖZETİ</text>
    ${columns
      .map(
        ([x, name, value]) =>
          `${label(x, 110, name)}<text x="${x}" y="116" font-size="4.8" font-weight="900" fill="#0b1f3a">${escapeXml(value)}</text>`
      )
      .join('')}`;
}

interface Card {
  markup: string;
  height: number;
}

function serviceCard(entry: ServiceHistoryEntry, index: number, y: number): Card {
  const complaintLines = wrapLines(entry.complaint || '—', 96);
  const partsLines = wrapLines(entry.replacedParts || '—', 96);
  const personLines = wrapLines(entry.technician || '—', 96);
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
    ${label(19, dateLabelY, 'Geliş ve Teslim Tarihi')}
    ${textBlock([dateText], 19, dateValueY, 3.8, 3.8, '800')}
    ${label(19, complaintLabelY, 'Arıza / Şikayet Notu')}
    ${textBlock(complaintLines, 19, complaintValueY, 3.6, lineHeight)}
    ${label(19, partsLabelY, 'Yapılan İşlemler ve Değişen Parçalar')}
    ${textBlock(partsLines, 19, partsValueY, 3.6, lineHeight)}
    ${label(19, personLabelY, 'İşlemi Yapan / Teslim Eden Personel')}
    ${textBlock(personLines, 19, personValueY, 3.6, lineHeight)}`;

  return { markup, height };
}

function pageMarkup(
  data: CihazSiciliPdfData,
  logo: string,
  flag: string,
  cards: string[],
  pageIndex: number,
  totalPages: number
): string {
  const { seriNo } = identityValues(data);
  const summary = `EWatt · Cihaz Sicil Raporu · ${seriNo}`;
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
      : `<text x="14" y="40" font-size="4.4" font-weight="900" fill="#1e90e8" letter-spacing="0.4">SERVİS GEÇMİŞİ (DEVAM)</text>
         ${cards.join('')}`;

  return `<svg xmlns="${SVG_NS}" width="${A4_W}mm" height="${A4_H}mm" viewBox="0 0 ${A4_W} ${A4_H}" font-family="Arial, Helvetica, sans-serif">
    <rect x="0" y="0" width="${A4_W}" height="${A4_H}" fill="#ffffff" />
    ${headerMarkup(data, logo, flag, `Sayfa ${pageIndex + 1}/${totalPages}`)}
    ${body}
    <line x1="14" y1="286" x2="196" y2="286" stroke="#3fb833" stroke-width="1" />
    <text x="14" y="291" font-size="3.4" fill="#41546d">${escapeXml(summary)}</text>
    <text x="196" y="291" text-anchor="end" font-size="3.4" fill="#41546d">EWATT | STK • MFG • SRV</text>
  </svg>`;
}

function buildPages(data: CihazSiciliPdfData, logo: string, flag: string): string[] {
  const pageCards: string[][] = [];
  let cards: string[] = [];
  let y = 134;

  for (const [index, entry] of (data.history?.kayitlar || []).entries()) {
    const card = serviceCard(entry, index, y);
    if (y + card.height > 282) {
      pageCards.push(cards);
      cards = [];
      y = 48;
    }
    const placed = serviceCard(entry, index, y);
    cards.push(placed.markup);
    y += placed.height + 3;
  }
  pageCards.push(cards);

  return pageCards.map((pageCardsItem, index) =>
    pageMarkup(data, logo, flag, pageCardsItem, index, pageCards.length)
  );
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

/** Cihaz sicilini A4 PDF olarak indirir; dosya adı seri numarasına göre oluşur. */
export async function downloadCihazSiciliPdf(data: CihazSiciliPdfData): Promise<void> {
  const seriNo = data.info?.seriNo || data.device.seri_no || '';
  if (!seriNo) return;

  const logo = await loadLogoDataUrl();
  const flag = flagHref();
  const pages = buildPages(data, logo, flag);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  for (let index = 0; index < pages.length; index += 1) {
    const canvas = await svgToCanvas(pages[index]);
    if (index > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, A4_W, A4_H, undefined, 'FAST');
  }

  pdf.save(`${safeFileName(seriNo)}-Cihaz-Sicili.pdf`);
}
