/**
 * Barkodla işlenen test raporunun A4 yazdırma / PDF çıktısı.
 *
 * Aynı HTML hem yeni pencerede yazdırmada hem de "PDF olarak kaydet"
 * akışında kullanılır. Çıktıda EWatt başlığı, seri no + Code 128 barkod,
 * model, üretim tarihi, test tarihi, ölçüm değerleri, sonuç ve onay alanı
 * bulunur.
 */
import { EWATT_LOGO_SRC } from '../lib/brand';
import { formatDateTR, formatDateTimeTR } from '../utils/dateFormat';
import type { StokCihaz, StokTestRaporu } from './types';
import { barcode128Svg } from './Barcode128';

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
export function buildTestRaporuPrintHtml(
  rapor: StokTestRaporu,
  device?: StokCihaz | null
): string {
  const logo = new URL(EWATT_LOGO_SRC, window.location.href).href;
  const barcode = barcode128Svg(rapor.seri_no, { height: 90, showText: false });
  const gecti = rapor.sonuc === 'GECTI';
  const durumRenk = gecti ? '#15803d' : '#b91c1c';
  const durumZemin = gecti ? '#dcfce7' : '#fee2e2';

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Test Raporu · ${escapeHtml(rapor.seri_no)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #0b1f3a; }
    body { font-family: 'Segoe UI', Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .toolbar {
      position: sticky; top: 0; z-index: 10; display: flex; flex-wrap: wrap; gap: 8px;
      align-items: center; justify-content: space-between; padding: 10px 16px;
      background: #0b1f3a; color: #fff; font-size: 13px;
    }
    .toolbar button {
      border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 800; cursor: pointer;
      background: #2ed9a0; color: #062016;
    }
    .pages { padding: 16px; }
    .page {
      width: 182mm; min-height: 269mm; margin: 0 auto; background: #fff;
      border: 1px solid #d7e1ee; border-radius: 3mm; padding: 10mm 11mm;
    }
    .header { text-align: center; }
    .header img { width: 24mm; height: 24mm; object-fit: contain; }
    .brand { margin-top: 2mm; font-size: 13pt; font-weight: 900; letter-spacing: 0.4px; }
    .brand-sub { margin-top: 0.8mm; font-size: 8pt; font-weight: 700; letter-spacing: 1.4px; color: #5b6b80; }
    .title {
      margin-top: 4mm; font-size: 18pt; font-weight: 900; letter-spacing: 0.6px;
      text-transform: uppercase;
    }
    .rule { height: 2px; background: #0b1f3a; margin: 4mm 0 5mm; }
    .barcode-box {
      display: flex; align-items: center; justify-content: space-between; gap: 6mm;
      border: 1px solid #d7e1ee; border-radius: 2.5mm; padding: 3mm 4mm; margin-bottom: 5mm;
    }
    .barcode-box .barcode { width: 95mm; max-width: 100%; }
    .barcode-box .seri { text-align: right; }
    .barcode-box .seri span { display: block; font-size: 8pt; font-weight: 700; color: #5b6b80; }
    .barcode-box .seri b {
      display: block; margin-top: 1mm; font-family: Consolas, 'Courier New', monospace;
      font-size: 14pt; letter-spacing: 0.5px;
    }
    .section-label {
      margin: 0 0 2mm; font-size: 9pt; font-weight: 900; letter-spacing: 0.5px; color: #1d70b8;
      text-transform: uppercase;
    }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2.5mm; margin-bottom: 5mm; }
    .cell {
      border: 1px solid #d7e1ee; border-radius: 2mm; padding: 2mm 3mm; background: #f7fafd;
    }
    .cell span { display: block; font-size: 8pt; font-weight: 700; color: #5b6b80; }
    .cell b { display: block; margin-top: 0.8mm; font-size: 10.5pt; word-break: break-word; }
    .result {
      display: flex; align-items: center; justify-content: space-between; gap: 4mm;
      border: 1.5px solid ${durumRenk}; border-radius: 2.5mm; background: ${durumZemin};
      padding: 3.5mm 4mm; margin-bottom: 5mm;
    }
    .result span { font-size: 9pt; font-weight: 800; color: ${durumRenk}; }
    .result b { font-size: 16pt; font-weight: 900; color: ${durumRenk}; }
    .note {
      min-height: 18mm; border: 1px solid #d7e1ee; border-radius: 2mm; padding: 2.5mm 3mm;
      font-size: 9.5pt; line-height: 1.5; white-space: pre-wrap; word-break: break-word;
      background: #f7fafd; margin-bottom: 5mm;
    }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 22mm; margin-top: 14mm; }
    .signature { text-align: center; }
    .signature .role {
      display: block; margin-bottom: 2mm; font-size: 9pt; font-weight: 800; letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .signature .line { min-height: 15mm; border-bottom: 1px dotted #64748b; }
    .signature .hint { margin-top: 1.5mm; font-size: 8pt; color: #64748b; }
    footer {
      margin-top: 12mm; padding-top: 2.5mm; border-top: 1.5px solid #0b1f3a;
      text-align: center; font-size: 8.5pt; color: #41546d;
    }
    footer b { color: #0b1f3a; }
    @media print {
      .toolbar { display: none !important; }
      .pages { padding: 0; }
      .page { width: auto; min-height: 0; border: 0; border-radius: 0; padding: 0; }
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
        <img src="${escapeHtml(logo)}" alt="EWatt Logo" />
        <div class="brand">EWATT</div>
        <div class="brand-sub">STK • MFG • SRV</div>
        <div class="title">Test Raporu</div>
      </header>
      <div class="rule"></div>

      <div class="barcode-box">
        <div class="barcode">${barcode}</div>
        <div class="seri">
          <span>Seri No</span>
          <b>${escapeHtml(rapor.seri_no)}</b>
        </div>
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
