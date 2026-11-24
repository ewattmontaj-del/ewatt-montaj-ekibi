// Müşteriye çıkış fişi için yazdırılabilir sayfa.
// Harici paket kullanılmaz; tarayıcının "Yazdır > PDF olarak kaydet"
// özelliğiyle çıktı alınır.

export interface FisItem {
  ad: string;
  renk?: string | null;
  miktar: number;
  seriNo?: string | null;
}

export interface FisData {
  fisNo: string;
  tarih: string;
  musteriAdi: string;
  notMetni?: string | null;
  olusturan?: string | null;
  /** Fiş üstünde ayrı satır olarak gösterilir: "Teslim Eden: <ad>". */
  teslimEden?: string | null;
  /**
   * Renk ve seri no kolonlarını gösterir. Parça satışında false verilir.
   * Varsayılan true'dur; mevcut cihaz çıkış fişi davranışı korunur.
   */
  showDeviceColumns?: boolean;
  items: FisItem[];
}

const LOGO_URL = '/ewatt-logo.png';
const FIS_NOTU = 'Bu fiş fiyat bilgisi içermez, KDV hesaplaması yapılmamıştır.';

// Emoji yerine keskin inline SVG: Windows'ta "TR" bozulması olmaz.
// 24x24 viewBox ve r=12 daire, başlıktaki rozetle birebir aynı geometri.
const TR_FLAG_SVG = `<svg class="tr-flag" viewBox="0 0 24 24" role="img" aria-label="Türkiye">
  <circle cx="12" cy="12" r="12" fill="#E30A17" />
  <circle cx="11.1" cy="12" r="5.85" fill="#FFFFFF" />
  <circle cx="12.9" cy="12" r="4.65" fill="#E30A17" />
  <polygon points="14.63,9.9 15.23,11.55 16.88,11.55 15.53,12.6 16.05,14.1 14.63,13.05 13.2,14.1 13.73,12.6 12.38,11.55 14.03,11.55" fill="#FFFFFF" />
</svg>`;

function escapeHtml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFisDate(value: string): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) return `${match[3]}.${match[2]}.${match[1]}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('tr-TR');
}

/**
 * Fişi yeni sekmede açar. autoPrint true ise tarayıcı yazdırma penceresi
 * otomatik açılır; kullanıcı "PDF olarak kaydet" hedefini seçebilir.
 * Popup engellenirse false döner.
 */
export function printFis(fis: FisData, options?: { autoPrint?: boolean }): boolean {
  const win = window.open('', '_blank', 'width=920,height=1000');
  if (!win) return false;

  const autoPrint = options?.autoPrint !== false;
  const showDeviceColumns = fis.showDeviceColumns !== false;
  const logoUrl = new URL(LOGO_URL, window.location.href).href;

  const rows = fis.items
    .map((item, index) => {
      const base = `<td class="center">${index + 1}</td>
        <td>${escapeHtml(item.ad)}</td>`;
      const deviceCells = showDeviceColumns
        ? `<td class="center">${escapeHtml(item.renk || '—')}</td>
        <td class="center">${item.miktar}</td>
        <td class="mono">${escapeHtml(item.seriNo || '—')}</td>`
        : `<td class="center">${item.miktar}</td>`;
      return `<tr>${base}${deviceCells}</tr>`;
    })
    .join('');

  const emptyColspan = showDeviceColumns ? 5 : 3;
  const teslimEden = fis.teslimEden?.trim() || '—';
  const olusturan = fis.olusturan?.trim() || '—';
  const not = fis.notMetni?.trim();
  const notRow = not
    ? `<div class="box-row box-note"><span>Not</span><b>${escapeHtml(not)}</b></div>`
    : '';

  const printScript = autoPrint
    ? `<script>
        (function () {
          var done = false;
          function run() { if (done) return; done = true; window.print(); }
          window.addEventListener('load', function () { setTimeout(run, 150); });
          setTimeout(run, 1200);
        })();
      <\/script>`
    : '';

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(fis.fisNo)} · EWatt Çıkış Fişi</title>
  <style>
    :root {
      --yesil: #3fb833;
      --mavi: #1e90e8;
      --lacivert: #0b1f3a;
      --zebra: #f1f5fa;
    }
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    html, body {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      margin: 0;
      padding: 14mm;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: var(--lacivert);
      background: #fff;
      font-size: 11pt;
    }
    .sheet { max-width: 180mm; margin: 0 auto; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10mm;
      padding-bottom: 4mm;
    }
    .brand { display: flex; align-items: center; gap: 3mm; }
    .brand img {
      width: 26mm;
      height: 26mm;
      object-fit: contain;
      border: 1px solid #dce6f2;
      border-radius: 3mm;
      background: #fff;
    }
    .brand-main {
      margin-top: 0.3mm;
      font-size: 11pt;
      font-weight: 800;
      letter-spacing: 0.2px;
      line-height: 1.25;
      color: var(--lacivert);
      white-space: nowrap;
    }
    .brand-main .pipe { color: #8FD3FF; font-weight: 400; margin: 0 1mm; }
    .brand-main .tr-flag {
      display: inline-block;
      width: 3.2mm;
      height: 3.2mm;
      vertical-align: middle;
      margin-left: 0.6mm;
      border-radius: 50%;
      border: 1px solid rgba(0, 0, 0, 0.15);
    }
    .brand-main .dot-green { color: var(--yesil); }
    .brand-main .dot-blue { color: var(--mavi); }
    .brand-sub {
      margin-top: 1mm;
      font-size: 7.5pt;
      font-weight: 600;
      letter-spacing: 1.1px;
      color: #5b6b80;
      white-space: nowrap;
    }
    .doc-side { text-align: right; min-width: 62mm; }
    .doc-title {
      display: inline-block;
      background: var(--mavi);
      color: #fff;
      font-size: 13pt;
      font-weight: 800;
      padding: 1.8mm 5mm;
      border-radius: 2mm;
      letter-spacing: 0.4px;
    }
    .meta { margin-top: 3mm; width: 100%; border-collapse: collapse; }
    .meta td { padding: 0.8mm 0; font-size: 9pt; }
    .meta td:first-child { text-align: left; color: #5b6b80; }
    .meta td:last-child { text-align: right; font-weight: 800; color: var(--lacivert); }
    .accent-bar {
      height: 2.2mm;
      border-radius: 2mm;
      background: linear-gradient(90deg, var(--yesil) 0%, var(--yesil) 32%, var(--mavi) 32%, var(--mavi) 100%);
      margin-bottom: 5mm;
    }
    .info-box {
      border: 1px solid #cfdceb;
      border-top: 3px solid var(--yesil);
      border-radius: 3mm;
      background: #fafcff;
      padding: 3mm 4mm;
      margin-bottom: 5mm;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 2mm 8mm;
    }
    .box-row { display: flex; flex-direction: column; gap: 0.6mm; }
    .box-row span { color: #5b6b80; font-size: 8.5pt; font-weight: 700; }
    .box-row b { font-size: 10.5pt; color: var(--lacivert); }
    .box-note { grid-column: 1 / -1; }
    table.items { width: 100%; border-collapse: collapse; margin-top: 2mm; }
    table.items th, table.items td {
      border: 1px solid #cbd8e8;
      padding: 2.5mm 2mm;
      vertical-align: top;
    }
    table.items th {
      background: var(--mavi);
      color: #fff;
      font-size: 9pt;
      text-align: left;
      font-weight: 800;
    }
    table.items td { font-size: 10pt; color: var(--lacivert); }
    table.items tbody tr:nth-child(even) { background: var(--zebra); }
    .center { text-align: center; }
    .mono { font-family: Consolas, 'Courier New', monospace; font-size: 9pt; }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24mm;
      margin-top: 20mm;
    }
    .signature { text-align: center; }
    .signature .line { border-top: 1px solid var(--lacivert); height: 16mm; }
    .signature span { font-size: 10pt; font-weight: 800; color: var(--lacivert); }
    footer {
      margin-top: 10mm;
      padding-top: 3mm;
      border-top: 2px solid var(--yesil);
      color: #41546d;
      font-size: 8.5pt;
      text-align: center;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="sheet" data-fis-no="${escapeHtml(fis.fisNo)}">
    <header>
      <div class="brand">
        <img src="${escapeHtml(logoUrl)}" alt="EWatt Logo" />
        <div class="brand-copy">
          <div class="brand-main">EWATT${TR_FLAG_SVG} <span class="pipe">|</span> STK <span class="dot-green">•</span> MFG <span class="dot-blue">•</span> SRV</div>
          <div class="brand-sub">STOK • ÜRETİM • TEKNİK SERVİS</div>
        </div>
      </div>
      <div class="doc-side">
        <div class="doc-title">Çıkış Fişi</div>
        <table class="meta">
          <tr><td>Fiş No</td><td>${escapeHtml(fis.fisNo || '—')}</td></tr>
          <tr><td>Tarih</td><td>${escapeHtml(formatFisDate(fis.tarih))}</td></tr>
        </table>
      </div>
    </header>

    <div class="accent-bar"></div>

    <section class="info-box">
      <div class="box-row"><span>Müşteri</span><b>${escapeHtml(fis.musteriAdi || '—')}</b></div>
      <div class="box-row"><span>Teslim Eden</span><b>${escapeHtml(teslimEden)}</b></div>
      <div class="box-row"><span>Düzenleyen</span><b>${escapeHtml(olusturan)}</b></div>
      ${notRow}
    </section>

    <table class="items">
      <thead>
        <tr>
          <th style="width:12mm" class="center">#</th>
          <th>Ürün / Parça</th>
          ${
            showDeviceColumns
              ? `<th style="width:24mm" class="center">Renk</th>
          <th style="width:18mm" class="center">Miktar</th>
          <th style="width:48mm">Seri No</th>`
              : `<th style="width:24mm" class="center">Miktar</th>`
          }
        </tr>
      </thead>
      <tbody>
        ${rows || `<tr><td colspan="${emptyColspan}" class="center">Kalem bulunamadı</td></tr>`}
      </tbody>
    </table>

    <div class="signatures">
      <div class="signature">
        <div class="line"></div>
        <span>Teslim Eden</span>
      </div>
      <div class="signature">
        <div class="line"></div>
        <span>Teslim Alan</span>
      </div>
    </div>

    <footer>${FIS_NOTU}</footer>
  </div>
  ${printScript}
</body>
</html>`);
  win.document.close();
  win.focus();

  return true;
}
