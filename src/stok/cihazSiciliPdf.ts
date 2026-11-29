/**
 * Cihaz Sicili raporunu tek kaynaktan üretir.
 *
 * Aynı SVG sayfaları hem önizleme modalında hem PDF/canvas çıktısında
 * kullanılır; böylece ekranda görülen rapor ile indirilen/yazdırılan belge
 * birebir aynıdır. Türkçe karakterler ve logo SVG üzerinden çizilir.
 *
 * Tasarım, STOK ÇIKIŞ FİŞİ ile aynı kurumsal standardı izler; renk ve başlık
 * sabitleri src/stok/fisOrtakTasarim.ts içindedir.
 */
import { jsPDF } from 'jspdf';
import { getCurrentUser } from '../authService';
import type { SerialLookupResult } from './stokApi';
import type { ServiceHistoryEntry, ServiceHistorySummary } from './serviceHistory';
import { formatStokDurumu } from './stokDurumu';
import type { StokCihaz } from './types';
import { formatDate } from './ui';
import { formatDateTimeTR } from '../utils/dateFormat';
import { EWATT_LOGO_SRC } from '../lib/brand';
import {
  FIS_IMZA_BIR,
  FIS_IMZA_IKI,
  FIS_LOGO_MM,
  FIS_MARKA_ALT_METNI,
  FIS_RENKLER,
  FIS_SVG_YAZI_TIPI,
  fisAltBilgiSvg,
  fisMarkaSvg,
} from './fisOrtakTasarim';

const SVG_NS = 'http://www.w3.org/2000/svg';
const A4_W = 210;
const A4_H = 297;
const DPI = 150;
const CANVAS_W = Math.round((A4_W / 25.4) * DPI);
const CANVAS_H = Math.round((A4_H / 25.4) * DPI);
const LOGO_PATH = EWATT_LOGO_SRC;
const TRANSPARENT_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const { kirmizi, mavi, kurumsalMavi, lacivert, acikKutu, kutuCerceve, tabloCerceve, zebra, ozet, muted, imzaCizgi } = FIS_RENKLER;

/** Sayfa içindeki sabit y konumları (mm). */
const Y = {
  logo: 7,
  marka: 39,
  markaAlt: 43,
  baslik: 51,
  ustCizgi: 55,
  kimlikEtiket: 60,
  kimlikSatir1: 62,
  kimlikSatir2: 75.5,
  kimlikYukseklik: 12.5,
  ozetEtiket: 94,
  ozetBaslik: 96,
  ozetSatir: 102,
  gecmisEtiket: 116,
  gecmisBaslik: 118,
  ilkSatir: 124,
  devamBaslik: 60,
  devamIlkSatir: 66,
  satirYukseklik: 14,
  satirSiniri: 235,
  imzaBaslik: 245,
  imzaAd: 254,
  imzaNot: 259,
  imzaCizgiY: 262,
  altCizgi: 272,
  altMarka: 279,
  altDuzenleyen: 284.5,
  altSatir: 290,
} as const;

/** Kimlik kutularının x konumları ve genişliği (mm). */
const KUTU_X = [14, 75.3, 136.7];
const KUTU_W = 59.3;

/** Servis geçmişi tablo sütunları (mm). */
const TABLO_SUTUNLAR = [
  {x: 14, w: 10, baslik: '#', hizala: 'middle' as const},
  {x: 24, w: 36, baslik: 'TAKİP KODU', hizala: 'start' as const},
  {x: 60, w: 28, baslik: 'TARİH', hizala: 'start' as const},
  {x: 88, w: 70, baslik: 'ARIZA / İŞLEM', hizala: 'start' as const},
  {x: 158, w: 38, baslik: 'DURUM', hizala: 'middle' as const},
];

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

  // Çok uzun serbest metinler tek satıra sığdırılır; son satır üç nokta ile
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
  fill: string = lacivert,
  anchor: 'start' | 'middle' | 'end' = 'start'
): string {
  const tspans = lines
    .map(
      (line, index) =>
        `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`
    )
    .join('');
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${tspans}</text>`;
}

function label(x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end' = 'start'): string {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="2.9" font-weight="800" fill="${muted}" letter-spacing="0.25">${escapeXml(text)}</text>`;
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

/** Ortalanmış logo + kırmızı/mavi noktalı marka + lacivert belge başlığı. */
function headerMarkup(logo: string): string {
  const logoX = (A4_W - FIS_LOGO_MM) / 2;
  return `<header>
    <rect x="${logoX - 1}" y="${Y.logo - 1}" width="${FIS_LOGO_MM + 2}" height="${FIS_LOGO_MM + 2}" rx="3" fill="#ffffff" stroke="#dce6f2" stroke-width="0.4" />
    <image href="${escapeXml(logo)}" x="${logoX}" y="${Y.logo}" width="${FIS_LOGO_MM}" height="${FIS_LOGO_MM}" preserveAspectRatio="xMidYMid meet" />
    ${fisMarkaSvg(A4_W / 2, Y.marka, 7.2)}
    <text x="${A4_W / 2}" y="${Y.markaAlt}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="4" font-weight="700" letter-spacing="0.35" fill="${muted}">${FIS_MARKA_ALT_METNI}</text>
    <text x="${A4_W / 2}" y="${Y.baslik}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="12.5" font-weight="900" letter-spacing="0.4" fill="${lacivert}">CİHAZ SİCİL FİŞİ</text>
  </header>
  <line x1="14" y1="${Y.ustCizgi}" x2="196" y2="${Y.ustCizgi}" stroke="${tabloCerceve}" stroke-width="0.6" />`;
}

/** STOK ÇIKIŞ FİŞİ'ndeki yuvarlatılmış açık bilgi kutuları düzeni. */
function identityCardMarkup(data: CihazSiciliPdfData): string {
  const { seriNo, model, tarih, fisNo, musteri, durum } = identityValues(data);
  const alanlar = [seriNo, model, tarih, fisNo, musteri, durum];
  const etiketler = ['Seri No', 'Marka / Model', 'Üretim / Çıkış Tarihi', 'Fiş No', 'Güncel Müşteri', 'Stok Durumu'];

  const kutular = etiketler
    .map((etiket, index) => {
      const x = KUTU_X[index % 3];
      const y = index < 3 ? Y.kimlikSatir1 : Y.kimlikSatir2;
      return `<rect x="${x}" y="${y}" width="${KUTU_W}" height="${Y.kimlikYukseklik}" rx="2" fill="${acikKutu}" stroke="${kutuCerceve}" stroke-width="0.4" />
        ${label(x + 3, y + 4.2, etiket)}
        ${textBlock(wrapLines(alanlar[index], 26, 1), x + 3, y + 9.6, 4.1, 3.8, '800')}`;
    })
    .join('');

  return `<text x="14" y="${Y.kimlikEtiket}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="4" font-weight="900" fill="${kurumsalMavi}" letter-spacing="0.4">CİHAZ KİMLİK BİLGİLERİ</text>
    ${kutular}`;
}

/** Servis özeti: mavi başlık satırı + çerçeveli veri satırı. */
function summaryMarkup(data: CihazSiciliPdfData): string {
  const h = data.history;
  const sonGelis = h?.sonGelis ? formatDate(h.sonGelis) : '—';
  const kolonlar = [
    { baslik: 'TOPLAM SERVİS', deger: String(h?.toplam || 0) },
    { baslik: 'TAMAMLANAN', deger: String(h?.tamamlanan || 0) },
    { baslik: 'AÇIK KAYIT', deger: String(h?.acik || 0) },
    { baslik: 'SON GELİŞ', deger: sonGelis },
  ];
  const genislik = 182 / kolonlar.length;

  const baslikHucreleri = kolonlar
    .map((kolon, index) => {
      const x = 14 + index * genislik;
      return `<rect x="${x}" y="${Y.ozetBaslik}" width="${genislik}" height="6" fill="${kurumsalMavi}" stroke="#ffffff" stroke-width="0.3" />
        <text x="${x + genislik / 2}" y="${Y.ozetBaslik + 4}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.1" font-weight="800" fill="#ffffff" letter-spacing="0.2">${escapeXml(kolon.baslik)}</text>`;
    })
    .join('');

  const degerHucreleri = kolonlar
    .map((kolon, index) => {
      const x = 14 + index * genislik;
      return `<rect x="${x}" y="${Y.ozetSatir}" width="${genislik}" height="8" fill="${index % 2 === 0 ? '#ffffff' : zebra}" stroke="${tabloCerceve}" stroke-width="0.4" />
        <text x="${x + genislik / 2}" y="${Y.ozetSatir + 5.4}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="4.8" font-weight="900" fill="${lacivert}">${escapeXml(kolon.deger)}</text>`;
    })
    .join('');

  return `<text x="14" y="${Y.ozetEtiket}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="4" font-weight="900" fill="${kurumsalMavi}" letter-spacing="0.4">SERVİS ÖZETİ</text>
    ${baslikHucreleri}
    ${degerHucreleri}`;
}

/** Kronolojik servis geçmişi tablo başlığı. */
function historyHeaderMarkup(y: number): string {
  const hucreler = TABLO_SUTUNLAR.map((sutun) => {
    const x = sutun.hizala === 'middle' ? sutun.x + sutun.w / 2 : sutun.x + 2;
    return `<rect x="${sutun.x}" y="${y}" width="${sutun.w}" height="6" fill="${kurumsalMavi}" stroke="#ffffff" stroke-width="0.3" />
      <text x="${x}" y="${y + 4}" text-anchor="${sutun.hizala}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.1" font-weight="800" fill="#ffffff" letter-spacing="0.2">${escapeXml(sutun.baslik)}</text>`;
  }).join('');
  return hucreler;
}

/** Tek servis kaydı, temiz çerçeveli tablo satırı. */
function serviceRow(entry: ServiceHistoryEntry, index: number, y: number, zebraMi: boolean): string {
  const h = Y.satirYukseklik;
  const tarih = `${formatDate(entry.receivedDate)} → ${
    entry.deliveredDate ? formatDate(entry.deliveredDate) : 'Teslim edilmedi'
  }`;
  const ariza = `Arıza: ${entry.complaint || '—'}`;
  const islem = `İşlem: ${entry.replacedParts || '—'}`;
  const personel = entry.technician || '—';
  const durum = entry.statusLabel || (entry.tamamlandi ? 'Teslim Edildi' : 'Serviste');
  const tamamlandi = Boolean(entry.tamamlandi);
  const durumBg = tamamlandi ? ozet : zebra;
  const durumFg = tamamlandi ? kurumsalMavi : muted;

  const dikeyCizgiler = TABLO_SUTUNLAR.slice(1)
    .map((sutun) => `<line x1="${sutun.x}" y1="${y}" x2="${sutun.x}" y2="${y + h}" stroke="${tabloCerceve}" stroke-width="0.35" />`)
    .join('');

  return `<g>
    <rect x="14" y="${y}" width="182" height="${h}" fill="${zebraMi ? zebra : '#ffffff'}" stroke="${tabloCerceve}" stroke-width="0.4" />
    ${dikeyCizgiler}
    ${textBlock([String(index + 1)], 19, y + 8, 3.4, 3.4, '800', lacivert, 'middle')}
    ${textBlock(wrapLines(entry.trackingCode || '—', 20, 1), 26, y + 8, 3.2, 3.2, '700', lacivert)}
    ${textBlock([tarih], 62, y + 8, 3.2, 3.2, '600', lacivert)}
    ${textBlock(wrapLines(ariza, 42, 1), 90, y + 5.6, 3.2, 3.2, '600', lacivert)}
    ${textBlock(wrapLines(islem, 42, 1), 90, y + 10.4, 3.2, 3.2, '600', muted)}
    ${textBlock(wrapLines(personel, 20, 1), 90, y + 13.2, 2.8, 2.8, '600', muted)}
    <rect x="160" y="${y + 4.2}" width="34" height="5.6" rx="2.8" fill="${durumBg}" stroke="${kutuCerceve}" stroke-width="0.3" />
    <text x="177" y="${y + 8}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.1" font-weight="800" fill="${durumFg}">${escapeXml(durum)}</text>
  </g>`;
}

/** STOK ÇIKIŞ FİŞİ ile aynı imza ve kurumsal alt bilgi bloğu. */
function footerMarkup(seriNo: string, duzenleyen: string, pageIndex: number, totalPages: number): string {
  return `<line x1="14" y1="238" x2="196" y2="238" stroke="${tabloCerceve}" stroke-width="0.5" />
    <text x="56" y="${Y.imzaBaslik}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.8" font-weight="900" fill="${lacivert}" letter-spacing="0.5">${FIS_IMZA_BIR}</text>
    <text x="154" y="${Y.imzaBaslik}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.8" font-weight="900" fill="${lacivert}" letter-spacing="0.5">${FIS_IMZA_IKI}</text>
    ${textBlock(wrapLines(duzenleyen, 34, 1), 56, Y.imzaAd, 4, 3.8, '800', lacivert, 'middle')}
    ${textBlock(['(İmza)'], 56, Y.imzaNot, 3.3, 3.3, '600', muted, 'middle')}
    ${textBlock(wrapLines('Müşteri', 34, 1), 154, Y.imzaAd, 4, 3.8, '800', lacivert, 'middle')}
    ${textBlock(['(İmza)'], 154, Y.imzaNot, 3.3, 3.3, '600', muted, 'middle')}
    <line x1="14" y1="${Y.imzaCizgiY}" x2="98" y2="${Y.imzaCizgiY}" stroke="${imzaCizgi}" stroke-width="0.5" stroke-dasharray="1 1" />
    <line x1="112" y1="${Y.imzaCizgiY}" x2="196" y2="${Y.imzaCizgiY}" stroke="${imzaCizgi}" stroke-width="0.5" stroke-dasharray="1 1" />
    <line x1="14" y1="${Y.altCizgi}" x2="105" y2="${Y.altCizgi}" stroke="${kirmizi}" stroke-width="0.8" />
    <line x1="105" y1="${Y.altCizgi}" x2="196" y2="${Y.altCizgi}" stroke="${mavi}" stroke-width="0.8" />
    ${fisAltBilgiSvg(A4_W / 2, Y.altMarka, 3.5)}
    <text x="${A4_W / 2}" y="${Y.altDuzenleyen}" text-anchor="middle" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.2" font-weight="600" fill="${muted}">Düzenleyen: <tspan font-weight="800" fill="${lacivert}">${escapeXml(duzenleyen)}</tspan></text>
    <text x="14" y="${Y.altSatir}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.2" font-weight="600" fill="${muted}">Belge doğrulama: EWATT • STK • MFG • SRV · ${escapeXml(seriNo)}</text>
    <text x="196" y="${Y.altSatir}" text-anchor="end" font-family="${FIS_SVG_YAZI_TIPI}" font-size="3.35" font-weight="800" fill="${muted}">Sayfa ${pageIndex + 1} / ${totalPages}</text>`;
}

function pageMarkup(
  data: CihazSiciliPdfData,
  logo: string,
  satirlar: string[],
  pageIndex: number,
  totalPages: number
): string {
  const { seriNo } = identityValues(data);
  const duzenleyen = getCurrentUser()?.fullName?.trim() || 'EWATT Teknik Servis';
  const ilkSayfa = pageIndex === 0;
  const gecmisEtiketY = ilkSayfa ? Y.gecmisEtiket : 57;
  const baslikY = ilkSayfa ? Y.gecmisBaslik : Y.devamBaslik;
  const ilkSatirY = ilkSayfa ? Y.ilkSatir : Y.devamIlkSatir;

  const bosDurum = satirlar.length
    ? ''
    : `<rect x="14" y="${ilkSatirY}" width="182" height="16" rx="2" fill="${ozet}" stroke="${kutuCerceve}" stroke-width="0.4" />
       <text x="18" y="${ilkSatirY + 10}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="4.2" font-weight="800" fill="${kurumsalMavi}">İlk Kez / Henüz teknik servis kaydı bulunmuyor.</text>`;

  const ustBoluk = ilkSayfa
    ? `${identityCardMarkup(data)}
       ${summaryMarkup(data)}`
    : '';

  return `<svg xmlns="${SVG_NS}" width="${A4_W}mm" height="${A4_H}mm" viewBox="0 0 ${A4_W} ${A4_H}" font-family="${FIS_SVG_YAZI_TIPI}">
    <rect x="0" y="0" width="${A4_W}" height="${A4_H}" fill="#ffffff" />
    ${headerMarkup(logo)}
    ${ustBoluk}
    <text x="14" y="${gecmisEtiketY}" font-family="${FIS_SVG_YAZI_TIPI}" font-size="4.4" font-weight="900" fill="${kurumsalMavi}" letter-spacing="0.4">${
      ilkSayfa ? 'KRONOLOJİK SERVİS GEÇMİŞİ' : 'KRONOLOJİK SERVİS GEÇMİŞİ (DEVAM)'
    }</text>
    ${historyHeaderMarkup(baslikY)}
    ${bosDurum}
    ${satirlar.join('')}
    ${footerMarkup(seriNo, duzenleyen, pageIndex, totalPages)}
  </svg>`;
}

function buildPages(data: CihazSiciliPdfData, logo: string): string[] {
  const kayitlar = data.history?.kayitlar || [];
  const sayfaSatirlari: string[][] = [];
  let satirlar: string[] = [];
  let y: number = Y.ilkSatir;

  for (const [index, entry] of kayitlar.entries()) {
    let satir = serviceRow(entry, index, y, satirlar.length % 2 === 1);
    // İlk sayfa üst bilgi kartlarıyla başlar; taşan kayıtlar yeni sayfaya geçer.
    if (y + Y.satirYukseklik > Y.satirSiniri && satirlar.length > 0) {
      sayfaSatirlari.push(satirlar);
      satirlar = [];
      y = Y.devamIlkSatir;
      satir = serviceRow(entry, index, y, false);
    }
    satirlar.push(satir);
    y += Y.satirYukseklik;
  }
  sayfaSatirlari.push(satirlar);

  const toplamSayfa = sayfaSatirlari.length;
  return sayfaSatirlari.map((sayfaSatirlari, index) =>
    pageMarkup(data, logo, sayfaSatirlari, index, toplamSayfa)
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
    pages: buildPages(data, logo),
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
    .sicil-page svg { display: block; width: 210mm; height: 297mm; font-family: ${FIS_SVG_YAZI_TIPI}; }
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
  iframe.setAttribute('title', 'Cihaz Sicil Fişi');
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
