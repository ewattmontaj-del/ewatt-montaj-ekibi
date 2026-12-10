/**
 * Barkodla/QR ile işlenen test raporunun A4 yazdırma / PDF çıktısı.
 *
 * Aynı HTML hem yeni pencerede yazdırmada hem de "PDF olarak kaydet"
 * akışında kullanılır. Çıktıda orijinal EWatt logosu, seri no + QR kod,
 * model, üretim tarihi, test tarihi, ölçüm değerleri, sonuç ve onay alanı
 * bulunur.
 */
import { formatDateTR, formatDateTimeTR } from '../utils/dateFormat';
import type { StokCihaz, StokTestRaporu } from './types';
import { EWATT_LABEL_LOGO_DATA_URL, qrCodeSvg } from './etiketSablonlari';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sonucEtiketi(sonuc: StokTestRaporu['sonuc']): string {
  return sonuc === 'GECTI' ? 'GEÇTİ (PASS)' : 'KALDI (FAIL)';
}

function olcumDegeri(value: number | null, birim: string): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const sayi = Number(value);
  const metin = Number.isInteger(sayi) ? String(sayi) : sayi.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${metin} ${birim}`;
}

function modelAdi(rapor: StokTestRaporu, device?: StokCihaz | null): string {
  return (
    rapor.model ||
    [device?.stok_models?.kisa_ad, device?.stok_models?.tam_ad].filter(Boolean).join(' · ') ||
    '—'
  );
}

/** Yazdırılacak A4 HTML belgesi. `toolbar` yalnızca ekranda görünür. */
/** Yazdırılacak A4 HTML belgesi. `toolbar` yalnızca ekranda görünür. */
export function buildTestRaporuPrintHtml(
  rapor: StokTestRaporu,
  device?: StokCihaz | null
): string {
  const logo = EWATT_LABEL_LOGO_DATA_URL;
  const qr = qrCodeSvg(rapor.seri_no, 1);
  const gecti = rapor.sonuc === 'GECTI';
  const durumRenk = gecti ? '#15803d' : '#b91c1c';
  const durumZemin = gecti ? '#dcfce7' : '#fee2e2';

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Test Raporu · ${escapeHtml(rapor.seri_no)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #0b1f3a; }
    body { font-family: 'Segoe UI', Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-size: 9.5pt; }
    .toolbar {
      position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 8px;
      align-items: center; justify-content: space-between; padding: 10px 16px;
      background: #0b1f3a; color: #fff; font-size: 13px;
    }
    .toolbar button {
      border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 800; cursor: pointer;
      background: #2ed9a0; color: #062016;
    }
    .pages { padding: 12px; }
    .page {
      width: 190mm; max-width: 100%; margin: 0 auto; background: #fff;
      border: 1px solid #d7e1ee; border-radius: 2.5mm; padding: 6mm 8mm;
    }
    .header { text-align: center; }
    .header img.logo { width: 28mm; height: auto; max-height: 20mm; object-fit: contain; display: block; margin: 0 auto; }
    .brand { margin-top: 1.5mm; font-size: 12pt; font-weight: 900; letter-spacing: 0.5px; }
    .title {
      margin-top: 2.5mm; font-size: 16pt; font-weight: 900; letter-spacing: 0.6px;
      text-transform: uppercase;
    }
    .rule { height: 1.5px; background: #0b1f3a; margin: 3mm 0 3.5mm; }
    .qr-box {
      display: flex; align-items: center; justify-content: space-between; gap: 5mm;
      border: 1px solid #d7e1ee; border-radius: 2.5mm; padding: 2.5mm 4mm; margin-bottom: 3.5mm;
    }
    .qr-wrap { display: flex; align-items: center; gap: 4mm; }
    .qr-wrap .qr { width: 22mm; height: 22mm; flex: 0 0 22mm; }
    .qr-wrap .qr svg { width: 22mm; height: 22mm; display: block; }
    .qr-meta span { display: block; font-size: 7.5pt; font-weight: 700; color: #5b6b80; text-transform: uppercase; letter-spacing: 0.4px; }
    .qr-meta b {
      display: block; margin-top: 1mm; font-family: Consolas, 'Courier New', monospace;
      font-size: 13pt; letter-spacing: 0.4px; color: #0b1f3a;
    }
    .qr-note { font-size: 7.5pt; color: #5b6b80; text-align: right; line-height: 1.4; }
    .section-label {
      margin: 0 0 1.5mm; font-size: 8.5pt; font-weight: 900; letter-spacing: 0.5px; color: #1d70b8;
      text-transform: uppercase;
    }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; margin-bottom: 3.5mm; }
    .cell {
      border: 1px solid #d7e1ee; border-radius: 2mm; padding: 1.8mm 2.5mm; background: #f7fafd;
    }
    .cell span { display: block; font-size: 7.5pt; font-weight: 700; color: #5b6b80; }
    .cell b { display: block; margin-top: 0.6mm; font-size: 10pt; word-break: break-word; line-height: 1.25; }
    .result {
      display: flex; align-items: center; justify-content: space-between; gap: 4mm;
      border: 1.5px solid ${durumRenk}; border-radius: 2.5mm; background: ${durumZemin};
      padding: 2.5mm 4mm; margin-bottom: 3.5mm;
    }
    .result span { font-size: 9pt; font-weight: 800; color: ${durumRenk}; }
    .result b { font-size: 15pt; font-weight: 900; color: ${durumRenk}; }
    .note {
      min-height: 14mm; border: 1px solid #d7e1ee; border-radius: 2mm; padding: 2mm 2.5mm;
      font-size: 9pt; line-height: 1.4; white-space: pre-wrap; word-break: break-word;
      background: #f7fafd; margin-bottom: 3.5mm;
    }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 18mm; margin-top: 8mm; }
    .signature { text-align: center; }
    .signature .role {
      display: block; margin-bottom: 1.5mm; font-size: 8.5pt; font-weight: 800; letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .signature .line { min-height: 12mm; border-bottom: 1px dotted #64748b; }
    .signature .hint { margin-top: 1.2mm; font-size: 7.5pt; color: #64748b; }
    footer {
      margin-top: 6mm; padding-top: 2mm; border-top: 1px solid #0b1f3a;
      text-align: center; font-size: 8pt; color: #41546d; line-height: 1.4;
    }
    footer b { color: #0b1f3a; }
    @media print {
      .toolbar { display: none !important; }
      .pages { padding: 0; }
      .page { width: auto; max-width: none; border: 0; border-radius: 0; padding: 0; margin: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>Yazdırma penceresinde <b>Hedef: PDF olarak kaydet</b> seçerek test raporunu PDF indirebilirsiniz.</span>
    <button type="button" onclick="window.print()">Yazdır / PDF</button>
  </div>
  <div class="pages">
    <section class="page">
      <header class="header">
        <img class="logo" src="${escapeHtml(logo)}" alt="EWatt Logo" />
        <div class="brand">EWATT</div>
        <div class="title">Test Raporu</div>
      </header>
      <div class="rule"></div>

      <div class="qr-box">
        <div class="qr-wrap">
          <div class="qr">${qr}</div>
          <div class="qr-meta">
            <span>Seri No</span>
            <b>${escapeHtml(rapor.seri_no)}</b>
          </div>
        </div>
        <div class="qr-note">QR kod seri numarasını içerir.<br/>Okutma için kamerayı yaklaştırın.</div>
      </div>

      <div class="section-label">Cihaz ve Test Bilgileri</div>
      <div class="grid">
        <div class="cell"><span>Marka / Model</span><b>${escapeHtml(modelAdi(rapor, device))}</b></div>
        <div class="cell"><span>Üretim Tarihi</span><b>${escapeHtml(
          device?.uretim_tarihi ? formatDateTR(device.uretim_tarihi) : '—'
        )}</b></div>
        <div class="cell"><span>Test Tarihi / Saati</span><b>${escapeHtml(
          formatDateTimeTR(rapor.test_tarihi)
        )}</b></div>
        <div class="cell"><span>Test Standı / Türü</span><b>${escapeHtml(rapor.test_standi)}</b></div>
        <div class="cell"><span>Ölçülen Voltaj</span><b>${escapeHtml(
          olcumDegeri(rapor.voltaj, 'V')
        )}</b></div>
        <div class="cell"><span>Test Süresi</span><b>${escapeHtml(
          olcumDegeri(rapor.sure_dk, 'dk')
        )}</b></div>
        <div class="cell"><span>Operatör</span><b>${escapeHtml(rapor.operator || '—')}</b></div>
        <div class="cell"><span>Test Sonucu</span><b style="color:${durumRenk}">${escapeHtml(
          sonucEtiketi(rapor.sonuc)
        )}</b></div>
      </div>

      <div class="result">
        <span>TEST SONUCU</span>
        <b>${escapeHtml(sonucEtiketi(rapor.sonuc))}</b>
      </div>

      <div class="section-label">Açıklama / Not</div>
      <div class="note">${escapeHtml(rapor.aciklama || '—')}</div>

      <div class="signatures">
        <div class="signature">
          <span class="role">Testi Yapan</span>
          <div class="line"></div>
          <div class="hint">${escapeHtml(rapor.operator || 'Ad Soyad / İmza')}</div>
        </div>
        <div class="signature">
          <span class="role">Onaylayan</span>
          <div class="line"></div>
          <div class="hint">Ad Soyad / İmza / Kaşe</div>
        </div>
      </div>

      <footer>
        <div><b>EWATT</b> · Şarj Cihazı Üretim ve Test Takip Sistemi</div>
        <div>Seri No: ${escapeHtml(rapor.seri_no)} · Rapor: ${escapeHtml(rapor.id)}</div>
      </footer>
    </section>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;
}

/** Test raporunu yeni pencerede açar; yazdır / PDF olarak kaydet ile çıktı alınır. */
export function printTestRaporu(rapor: StokTestRaporu, device?: StokCihaz | null): boolean {
  const win = window.open('', '_blank', 'width=860,height=940');
  if (!win) return false;
  win.document.write(buildTestRaporuPrintHtml(rapor, device));
  win.document.close();
  win.focus();
  return true;
}
