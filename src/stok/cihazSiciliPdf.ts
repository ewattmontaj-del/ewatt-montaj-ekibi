/**
 * Cihaz Sicili raporunu tek kaynaktan üretir.
 *
 * Sayfalar artık koordinatlı SVG metin yerleşimi DEĞİL, STOK ÇIKIŞ FİŞİ
 * (`fisYazdir.ts`) ile aynı kurumsal HTML + CSS tablo/antet yapısıdır.
 * Aynı HTML; önizlemede, yazdırmada ve PDF çıktısında kullanılır.
 *
 * - Logo, sayfaya `data:image/png;base64,...` olarak gömülür; yazdırma/PDF'te
 *   göreli yol veya Worker kaybı nedeniyle boş kalmaz.
 * - KRONOLOJİK SERVİS GEÇMİŞİ tablosunda TARİH sütunu sabit 115 px ve iki
 *   satır hâlindedir; ARIZA / İŞLEM sütununun üstüne binemez.
 *
 * Renk, logo boyutu, marka ve imza metinleri ortak tasarım dosyasındandır:
 * src/stok/fisOrtakTasarim.ts
 */
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { getCurrentUser } from '../authService';
import type { SerialLookupResult } from './stokApi';
import type { ServiceHistoryEntry, ServiceHistorySummary } from './serviceHistory';
import { formatStokDurumu } from './stokDurumu';
import type { StokCihaz } from './types';
import { formatDate } from './ui';
import { formatDateTimeTR } from '../utils/dateFormat';
import { EWATT_LOGO_SRC } from '../lib/brand';
import { imzaGorselHtml, imzaZamaniHtml, type FisImzaVerisi } from './fisImza';
import {
  FIS_IMZA_BIR,
  FIS_IMZA_IKI,
  FIS_LOGO_MM,
  FIS_MARKA_ALT_METNI,
  FIS_RENKLER,
  FIS_YAZI_TIPI,
  fisAltBilgiHtml,
  fisMarkaHtml,
} from './fisOrtakTasarim';

const LOGO_PATH = EWATT_LOGO_SRC;

/**
 * A4 yazdırılabilir alanı 194 × 281 mm. Önizlemede ölçülen satır yüksekliği
 * (~21 mm) ve sabit antet/imza/alt bilgi blokları dikkate alınarak ilk sayfa
 * 4, devam sayfaları 7 kayıtla sınırlandırılmıştır; böylece hiçbir sayfa
 * taşmaz ve PDF'te ek/boş sayfa oluşmaz.
 */
const MAX_ILK_SAYFA_SATIR = 4;
const MAX_DEVAM_SAYFA_SATIR = 7;

export interface CihazSiciliPdfData {
  device: StokCihaz;
  info: SerialLookupResult | null;
  history: ServiceHistorySummary | null;
  /** PDF üretiminden önce alınan dijital imzalar (fis_imzalar tablosundan). */
  imzalar?: FisImzaVerisi | null;
}

/** Önizleme, yazdırma ve PDF indirme için kullanılan ortak rapor verisi. */
export interface CihazSiciliRapor {
  seriNo: string;
  olusturmaZamani: string;
  /** Her biri bir A4 sayfası olan kurumsal HTML parçaları. */
  pages: string[];
  /** Rapor üretilirken kullanılan dijital imzalar (sheet için başlangıç değeri). */
  imzalar?: FisImzaVerisi | null;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Çok uzun serbest metinlerin satırı taşırmasını engeller. */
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

  if (maxLines && lines.length > maxLines) {
    const kisaltildi = lines.slice(0, maxLines);
    const son = kisaltildi[kisaltildi.length - 1];
    kisaltildi[kisaltildi.length - 1] = `${son.slice(0, Math.max(0, maxChars - 1))}…`;
    return kisaltildi;
  }
  return lines;
}

/**
 * Logo tek kez okunup base64 veri URL'sine çevrilir. Böylece hem iframe ile
 * yazdırmada hem canvas/jsPDF ile PDF üretiminde aynı gömülü görsel kullanılır.
 * Fetch başarısız olursa fiş yine de mutlak adresle devam eder (boş kalmaz).
 */
let logoPromise: Promise<string> | null = null;
function loadLogoDataUrl(): Promise<string> {
  if (!logoPromise) {
    logoPromise = (async () => {
      const mutlak = new URL(LOGO_PATH, window.location.href).href;
      try {
        const response = await fetch(mutlak, { cache: 'force-cache' });
        if (response.ok) {
          const blob = await response.blob();
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Logo okunamadı.'));
            reader.readAsDataURL(blob);
          });
          if (dataUrl.startsWith('data:image/')) return dataUrl;
        }
      } catch {
        // Mutlak adres son çare olarak kullanılır.
      }
      return mutlak;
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

/** STOK ÇIKIŞ FİŞİ ile aynı kurumsal yazdırma stilleri; `.sicil-page` ile sınırlı. */
export const CIHAZ_SICIL_STILLER = `
@page { size: A4 portrait; margin: 8mm; }
* { box-sizing: border-box; }
.sicil-page {
  --sicil-kirmizi: ${FIS_RENKLER.kirmizi};
  --sicil-mavi: ${FIS_RENKLER.mavi};
  --sicil-kurumsal: ${FIS_RENKLER.kurumsalMavi};
  --sicil-lacivert: ${FIS_RENKLER.lacivert};
  --sicil-acik-kutu: ${FIS_RENKLER.acikKutu};
  --sicil-kutu-cerceve: ${FIS_RENKLER.kutuCerceve};
  --sicil-tablo-cerceve: ${FIS_RENKLER.tabloCerceve};
  --sicil-zebra: ${FIS_RENKLER.zebra};
  --sicil-ozet: ${FIS_RENKLER.ozet};
  --sicil-muted: ${FIS_RENKLER.muted};
  --sicil-imza-cizgi: ${FIS_RENKLER.imzaCizgi};
  width: 194mm;
  min-height: 281mm;
  margin: 0 auto;
  background: #fff;
  color: var(--sicil-lacivert);
  font-family: ${FIS_YAZI_TIPI};
  font-size: 10pt;
  line-height: 1.25;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
  page-break-after: always;
  break-after: page;
}
.sicil-page:last-child { page-break-after: auto; break-after: auto; }
.sicil-page .sheet { width: 100%; }
.sicil-page .doc-header {
  display: flex; flex-direction: column; align-items: center; text-align: center; padding-top: 1mm;
}
.sicil-page .doc-header .logo {
  display: block;
  width: ${FIS_LOGO_MM}mm; height: ${FIS_LOGO_MM}mm;
  object-fit: contain; border: 1px solid #dce6f2; border-radius: 3mm; background: #fff;
}
.sicil-page .brand-main {
  margin-top: 2mm; font-size: 11pt; font-weight: 800; letter-spacing: 0.2px;
  line-height: 1.25; color: var(--sicil-lacivert); white-space: nowrap;
}
.sicil-page .brand-sub {
  margin-top: 0.8mm; font-size: 7.5pt; font-weight: 600; letter-spacing: 1.1px;
  color: var(--sicil-muted); white-space: nowrap;
}
.sicil-page .doc-title {
  margin-top: 2.5mm; font-size: 16pt; font-weight: 900; letter-spacing: 0.4px;
  color: var(--sicil-lacivert); text-transform: uppercase;
}
.sicil-page .header-rule { height: 1px; background: #cbd8e8; margin: 3mm 0 4mm; }
.sicil-page .section-label {
  margin: 0 0 2mm; font-size: 9pt; font-weight: 900; letter-spacing: 0.4px;
  color: var(--sicil-kurumsal);
}
.sicil-page .info-box {
  display: grid; grid-template-columns: 1fr 1fr 1.15fr; gap: 2mm; margin-bottom: 4mm;
}
.sicil-page .box-row {
  background: var(--sicil-acik-kutu); border: 1px solid var(--sicil-kutu-cerceve);
  border-radius: 2mm; padding: 2mm 2.5mm; display: flex; flex-direction: column;
  gap: 0.5mm; min-width: 0;
}
.sicil-page .box-row span { color: var(--sicil-muted); font-size: 8pt; font-weight: 700; }
.sicil-page .box-row b {
  color: var(--sicil-lacivert); font-size: 9.5pt; line-height: 1.3; word-break: break-word;
}
.sicil-page .box-row .box-badge {
  align-self: flex-start; background: var(--sicil-kurumsal); color: #fff;
  font-size: 8.5pt; font-weight: 800; padding: 0.6mm 2.5mm; border-radius: 1.5mm;
}
.sicil-page .ozet-tablo { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 4mm; }
.sicil-page .ozet-tablo th {
  background: var(--sicil-kurumsal); color: #fff; font-size: 8.5pt; font-weight: 800;
  text-align: center; padding: 1.6mm 2mm; border: 1px solid #fff;
}
.sicil-page .ozet-tablo td {
  background: #fff; text-align: center; font-size: 11pt; font-weight: 900;
  color: var(--sicil-lacivert); padding: 2mm; border: 1px solid var(--sicil-tablo-cerceve);
}
.sicil-page .ozet-tablo td.ift { background: var(--sicil-zebra); }
.sicil-page table.items { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 1mm; }
.sicil-page table.items th, .sicil-page table.items td {
  border: 1px solid var(--sicil-tablo-cerceve); padding: 1.8mm 2mm;
  vertical-align: top; overflow-wrap: anywhere;
}
.sicil-page table.items th {
  background: var(--sicil-kurumsal); color: #fff; font-size: 8.5pt;
  text-align: left; font-weight: 800;
}
.sicil-page table.items td { color: var(--sicil-lacivert); font-size: 9pt; }
.sicil-page table.items tbody tr:nth-child(even) { background: var(--sicil-zebra); }
.sicil-page table.items .center { text-align: center; }
.sicil-page table.items .mono, .sicil-page table.items .code {
  font-family: Consolas, 'Courier New', monospace; font-size: 8.5pt; font-weight: 800;
}
/* KRONOLOJİK SERVİS GEÇMİŞİ — TARİH sütunu sabit ve iki satır: asla binme olmaz. */
.sicil-page table.items td.tarih {
  width: 115px; min-width: 115px; max-width: 115px;
  white-space: nowrap; font-size: 8.5pt;
}
.sicil-page table.items .tarih-satir { display: block; white-space: nowrap; line-height: 1.35; }
.sicil-page table.items .tarih-ikinci { color: var(--sicil-muted); font-size: 8pt; }
.sicil-page table.items .islem { margin-top: 0.8mm; }
.sicil-page table.items .personel {
  margin-top: 0.8mm; color: var(--sicil-muted); font-size: 7.5pt; font-weight: 600;
}
.sicil-page table.items .durum {
  display: inline-block; white-space: nowrap; font-size: 8pt; font-weight: 800;
  padding: 0.5mm 2mm; border-radius: 2mm; border: 1px solid var(--sicil-kutu-cerceve);
}
.sicil-page table.items .durum.tamam { background: var(--sicil-ozet); color: var(--sicil-kurumsal); }
.sicil-page table.items .durum.acik { background: var(--sicil-zebra); color: var(--sicil-muted); }
.sicil-page table.items .bos-kayit {
  background: var(--sicil-ozet); color: var(--sicil-kurumsal); text-align: center; font-weight: 800;
}
.sicil-page .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 24mm; margin-top: 10mm; }
.sicil-page .signature { text-align: center; }
.sicil-page .signature .role {
  display: block; margin-bottom: 1.5mm; color: var(--sicil-lacivert);
  font-size: 9pt; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase;
}
.sicil-page .signature .sign-box {
  min-height: 12mm; padding-bottom: 1mm; border-bottom: 1px dotted var(--sicil-imza-cizgi);
}
.sicil-page .signature .sign-name {
  color: var(--sicil-lacivert); font-size: 10pt; font-weight: 800;
  line-height: 1.3; word-break: break-word;
}
.sicil-page .signature .sign-hint { color: var(--sicil-muted); font-size: 8.5pt; }
.sicil-page .signature .sign-image {
  display: block; margin: 0 auto; max-width: 100%; max-height: 11mm;
  width: auto; height: auto; object-fit: contain;
}
.sicil-page .signature .sign-time { margin-top: 1mm; color: var(--sicil-muted); font-size: 7.5pt; }
.sicil-page footer {
  margin-top: 8mm; padding-top: 2mm; border-top: 1.5px solid var(--sicil-kurumsal);
  color: #41546d; text-align: center;
}
.sicil-page .footer-brand {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
  gap: 1.5mm; font-size: 9pt; line-height: 1.4;
}
.sicil-page .footer-editor { margin-top: 1mm; color: var(--sicil-muted); font-size: 8.5pt; }
.sicil-page .footer-editor b { color: var(--sicil-lacivert); }
.sicil-page .footer-page { margin-top: 0.5mm; color: var(--sicil-muted); font-size: 8pt; font-weight: 700; }
`;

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

/** Ortalanmış base64 logo + kırmızı/mavi marka + lacivert belge başlığı. */
function headerMarkup(logo: string): string {
  return `<header class="doc-header">
    <img class="logo" src="${escapeHtml(logo)}" alt="EWatt Logo" />
    <div class="brand-main">${fisMarkaHtml()}</div>
    <div class="brand-sub">${FIS_MARKA_ALT_METNI}</div>
    <div class="doc-title">CİHAZ SİCİL FİŞİ</div>
  </header>
  <div class="header-rule"></div>`;
}

/** STOK ÇIKIŞ FİŞİ'ndeki yuvarlatılmış açık bilgi kutuları düzeni. */
function identityCardMarkup(data: CihazSiciliPdfData): string {
  const { seriNo, model, tarih, fisNo, musteri, durum } = identityValues(data);
  const alanlar = [seriNo, model, tarih, fisNo, musteri, durum];
  const etiketler = [
    'Seri No',
    'Marka / Model',
    'Üretim / Çıkış Tarihi',
    'Fiş No',
    'Güncel Müşteri',
    'Stok Durumu',
  ];
  const kutular = etiketler
    .map(
      (etiket, index) =>
        `<div class="box-row"><span>${escapeHtml(etiket)}</span><b>${escapeHtml(
          wrapLines(alanlar[index], 26, 1).join(' ')
        )}</b></div>`
    )
    .join('');

  return `<div class="section-label">CİHAZ KİMLİK BİLGİLERİ</div>
    <section class="info-box">${kutular}</section>`;
}

/** Servis özeti: mavi başlık satırı + çerçeveli veri satırı. */
function summaryMarkup(data: CihazSiciliPdfData): string {
  const h = data.history;
  const kolonlar = [
    { baslik: 'TOPLAM SERVİS', deger: String(h?.toplam || 0) },
    { baslik: 'TAMAMLANAN', deger: String(h?.tamamlanan || 0) },
    { baslik: 'AÇIK KAYIT', deger: String(h?.acik || 0) },
    { baslik: 'SON GELİŞ', deger: h?.sonGelis ? formatDate(h.sonGelis) : '—' },
  ];
  const basliklar = kolonlar
    .map((kolon) => `<th>${escapeHtml(kolon.baslik)}</th>`)
    .join('');
  const degerler = kolonlar
    .map(
      (kolon, index) =>
        `<td${index % 2 === 1 ? ' class="ift"' : ''}>${escapeHtml(kolon.deger)}</td>`
    )
    .join('');

  return `<div class="section-label">SERVİS ÖZETİ</div>
    <table class="ozet-tablo"><thead><tr>${basliklar}</tr></thead><tbody><tr>${degerler}</tr></tbody></table>`;
}

/** İki ayrı satırda tarih; TARİH sütununa sığması garanti edilir. */
function tarihHucresi(entry: ServiceHistoryEntry): string {
  const gelis = formatDate(entry.receivedDate);
  const teslim = entry.deliveredDate ? formatDate(entry.deliveredDate) : 'Teslim edilmedi';
  return `<span class="tarih-satir">${escapeHtml(gelis)}</span>
    <span class="tarih-satir tarih-ikinci">→ ${escapeHtml(teslim)}</span>`;
}

/** Tek servis kaydı: sabit genişlikli sütunlarla çakışmasız tablo satırı. */
function serviceRow(entry: ServiceHistoryEntry, index: number): string {
  const ariza = wrapLines(`Arıza: ${entry.complaint || '—'}`, 58, 2).join(' ');
  const islem = wrapLines(`İşlem: ${entry.replacedParts || '—'}`, 58, 1).join(' ');
  const personel = wrapLines(entry.technician || '—', 28, 1).join(' ');
  const durum = entry.statusLabel || (entry.tamamlandi ? 'Teslim Edildi' : 'Serviste');
  const tamamlandi = Boolean(entry.tamamlandi);

  return `<tr>
    <td class="center">${index + 1}</td>
    <td class="mono code">${escapeHtml(wrapLines(entry.trackingCode || '—', 22, 1).join(' '))}</td>
    <td class="tarih">${tarihHucresi(entry)}</td>
    <td>
      <div>${escapeHtml(ariza)}</div>
      <div class="islem">${escapeHtml(islem)}</div>
      <div class="personel">Personel: ${escapeHtml(personel)}</div>
    </td>
    <td class="center"><span class="durum ${tamamlandi ? 'tamam' : 'acik'}">${escapeHtml(durum)}</span></td>
  </tr>`;
}

/** STOK ÇIKIŞ FİŞİ ile aynı imza ve kurumsal alt bilgi bloğu. */
function footerMarkup(
  duzenleyen: string,
  musteri: string,
  seriNo: string,
  pageIndex: number,
  totalPages: number,
  imzalar: FisImzaVerisi | null | undefined
): string {
  return `<div class="signatures">
      <div class="signature">
        <span class="role">${FIS_IMZA_BIR}</span>
        <div class="sign-box">
          <div class="sign-name">${escapeHtml(duzenleyen)}</div>
          ${imzaGorselHtml(imzalar?.editorSignatureBase64, 'Düzenleyen imzası')}
        </div>
        ${imzaZamaniHtml(imzalar?.signedAt)}
      </div>
      <div class="signature">
        <span class="role">${FIS_IMZA_IKI}</span>
        <div class="sign-box">
          <div class="sign-name">${escapeHtml(musteri)}</div>
          ${imzaGorselHtml(imzalar?.receiverSignatureBase64, 'Teslim alan imzası')}
        </div>
        ${imzaZamaniHtml(imzalar?.signedAt)}
      </div>
    </div>
    <footer>
      <div class="footer-brand">${fisAltBilgiHtml()}</div>
      <p class="footer-editor">Düzenleyen: <b>${escapeHtml(duzenleyen)}</b></p>
      <p class="footer-page">Belge doğrulama: EWATT • STK • MFG • SRV · ${escapeHtml(
        seriNo
      )} — Sayfa ${pageIndex + 1} / ${totalPages}</p>
    </footer>`;
}

function pageMarkup(
  data: CihazSiciliPdfData,
  logo: string,
  satirlar: string[],
  pageIndex: number,
  totalPages: number
): string {
  const { seriNo, musteri } = identityValues(data);
  const duzenleyen = getCurrentUser()?.fullName?.trim() || 'EWATT Teknik Servis';
  const ilkSayfa = pageIndex === 0;
  const ustBoluk = ilkSayfa
    ? `${identityCardMarkup(data)}${summaryMarkup(data)}`
    : '';
  const bosDurum = satirlar.length
    ? ''
    : `<tr><td class="bos-kayit" colspan="5">İlk Kez / Henüz teknik servis kaydı bulunmuyor.</td></tr>`;

  return `<section class="sicil-page">
    <div class="sheet">
      ${headerMarkup(logo)}
      ${ustBoluk}
      <div class="section-label">${
        ilkSayfa ? 'KRONOLOJİK SERVİS GEÇMİŞİ' : 'KRONOLOJİK SERVİS GEÇMİŞİ (DEVAM)'
      }</div>
      <table class="items">
        <colgroup>
          <col style="width:10mm" />
          <col style="width:34mm" />
          <col style="width:115px" />
          <col />
          <col style="width:26mm" />
        </colgroup>
        <thead>
          <tr>
            <th class="center">#</th>
            <th>TAKİP KODU</th>
            <th>TARİH</th>
            <th>ARIZA / İŞLEM</th>
            <th class="center">DURUM</th>
          </tr>
        </thead>
        <tbody>${bosDurum}${satirlar.join('')}</tbody>
      </table>
      ${footerMarkup(duzenleyen, musteri, seriNo, pageIndex, totalPages, data.imzalar)}
    </div>
  </section>`;
}

function buildPages(data: CihazSiciliPdfData, logo: string): string[] {
  const kayitlar = data.history?.kayitlar || [];
  const sayfaSatirlari: string[][] = [];
  let grup: string[] = [];

  for (const [index, entry] of kayitlar.entries()) {
    const sinir = sayfaSatirlari.length === 0 ? MAX_ILK_SAYFA_SATIR : MAX_DEVAM_SAYFA_SATIR;
    if (grup.length >= sinir) {
      sayfaSatirlari.push(grup);
      grup = [];
    }
    grup.push(serviceRow(entry, index));
  }
  sayfaSatirlari.push(grup);

  const toplamSayfa = sayfaSatirlari.length;
  return sayfaSatirlari.map((satirlar, index) =>
    pageMarkup(data, logo, satirlar, index, toplamSayfa)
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
    imzalar: data.imzalar || null,
  };
}

/** Hazırlanmış raporu A4 PDF olarak indirir; dosya adı seri numarasına göre oluşur. */
export async function downloadCihazSiciliPdfRapor(rapor: CihazSiciliRapor): Promise<void> {
  if (!rapor.imzalar?.editorSignatureBase64 || !rapor.imzalar?.receiverSignatureBase64) {
    throw new Error('Dijital imza alınmadan Cihaz Sicili PDFi oluşturulamaz.');
  }
  const SAYFA_GENISLIGI_MM = 210;
  const SAYFA_YUKSEKLIGI_MM = 297;
  const KENAR_BOSLUGU_MM = 8;
  const KULLANILABILIR_GENISLIK = SAYFA_GENISLIGI_MM - 2 * KENAR_BOSLUGU_MM;
  const KULLANILABILIR_YUKSEKLIK = SAYFA_YUKSEKLIGI_MM - 2 * KENAR_BOSLUGU_MM;
  const olcek = Math.max(2, window.devicePixelRatio || 2);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  // PDF rasterizasyonu için aynı kurumsal HTML'yi ekran dışı bir kapsayıcıya koyarız.
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.className = 'sicil-pdf-host';
  host.style.cssText =
    'position:fixed;left:-10000px;top:0;width:194mm;background:#fff;pointer-events:none;';
  const stil = document.createElement('style');
  stil.textContent = `${CIHAZ_SICIL_STILLER}\n.sicil-pdf-host .sicil-page{break-after:auto;page-break-after:auto;}`;
  host.appendChild(stil);
  host.insertAdjacentHTML('beforeend', rapor.pages.join(''));
  document.body.appendChild(host);

  try {
    const sayfalar = Array.from(host.querySelectorAll<HTMLElement>('.sicil-page'));
    for (let index = 0; index < sayfalar.length; index += 1) {
      const canvas = await html2canvas(sayfalar[index], {
        scale: olcek,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      // En-boy oranını koruyarak A4 sayfasına (8 mm kenar boşluğuyla) sığdır.
      const oran = Math.min(
        KULLANILABILIR_GENISLIK / canvas.width,
        KULLANILABILIR_YUKSEKLIK / canvas.height
      );
      const genislik = canvas.width * oran;
      const yukseklik = canvas.height * oran;
      const x = (SAYFA_GENISLIGI_MM - genislik) / 2;
      const y = (SAYFA_YUKSEKLIGI_MM - yukseklik) / 2;

      // jsPDF ilk sayfayı zaten oluşturur; yalnızca devam sayfalarını ekle.
      // pdf.html() çağrısı yok; addPage() otomatik sayfalamayla çakışmaz.
      if (index > 0) pdf.addPage();
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.95),
        'JPEG',
        x,
        y,
        genislik,
        yukseklik,
        undefined,
        'FAST'
      );
    }
  } finally {
    host.remove();
  }

  pdf.save(`${safeFileName(rapor.seriNo)}-Cihaz-Sicili.pdf`);
}

/** Yazdırma belgesinin saf A4 HTML karşılığı (test edilebilir tek kaynak). */
export function buildCihazSiciliPrintHtml(rapor: CihazSiciliRapor): string {
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Cihaz Sicil Raporu · ${escapeHtml(rapor.seriNo)}</title>
  <style>html,body{margin:0;padding:0;background:#fff;}</style>
  <style>${CIHAZ_SICIL_STILLER}</style>
</head>
<body>${rapor.pages.join('')}</body>
</html>`;
}

/**
 * Raporu yalnızca A4 sayfalarını içeren izole bir iframe'den yazdırır.
 * Ana uygulama, modal çerçevesi ve düğmeler yazıcıya gönderilmez; çıktı
 * önizlemede görülen HTML sayfalarıyla birebir aynıdır.
 */
export function printCihazSiciliRapor(rapor: CihazSiciliRapor): boolean {
  if (!rapor.imzalar?.editorSignatureBase64 || !rapor.imzalar?.receiverSignatureBase64) {
    console.warn('[cihazSiciliPdf] İmzasız Cihaz Sicili yazdırma engellendi.');
    return false;
  }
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
  }, 100);
  return true;
}

/** Geriye dönük uyumluluk için tek adımda rapor üretip indirir. */
export async function downloadCihazSiciliPdf(data: CihazSiciliPdfData): Promise<void> {
  const rapor = await buildCihazSiciliRapor(data);
  await downloadCihazSiciliPdfRapor(rapor);
}
