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

function escapeHtml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(value: string): string {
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

  const teslimEden = fis.teslimEden?.trim()
    ? `<div class="teslim-eden">Teslim Eden: <b>${escapeHtml(fis.teslimEden.trim())}</b></div>`
    : '';

  const emptyColspan = showDeviceColumns ? 5 : 3;

  const note = fis.notMetni?.trim()
    ? `<div class="note"><span>Not</span><b>${escapeHtml(fis.notMetni.trim())}</b></div>`
    : '';

  win.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(fis.fisNo)} · EWatt Çıkış Fişi</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16mm;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      background: #fff;
      font-size: 11pt;
    }
    .sheet { max-width: 178mm; margin: 0 auto; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12mm;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 5mm;
    }
    .brand { font-size: 18pt; font-weight: 900; margin: 0; letter-spacing: 0.4px; }
    .doc-title { font-size: 13pt; font-weight: 700; margin: 1.5mm 0 0; color: #334155; }
    .meta { min-width: 58mm; }
    .meta div { display: flex; justify-content: space-between; gap: 6mm; padding: 1mm 0; }
    .meta span { color: #64748b; font-size: 9pt; }
    .meta b { font-size: 9.5pt; }
    .info { margin: 6mm 0 5mm; display: grid; grid-template-columns: 1fr 1fr; gap: 3mm 8mm; }
    .info > div { display: flex; flex-direction: column; gap: 0.8mm; }
    .info span { color: #64748b; font-size: 9pt; }
    .info b { font-size: 10.5pt; }
    .note { grid-column: 1 / -1; }
    .teslim-eden { margin: 0 0 5mm; font-size: 10.5pt; }
    .teslim-eden b { font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 2mm; }
    th, td { border: 1px solid #94a3b8; padding: 2.5mm 2mm; vertical-align: top; }
    th { background: #e2e8f0; font-size: 9pt; text-align: left; }
    td { font-size: 10pt; }
    .center { text-align: center; }
    .mono { font-family: Consolas, 'Courier New', monospace; font-size: 9pt; }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24mm;
      margin-top: 20mm;
    }
    .signature { text-align: center; }
    .signature .line { border-top: 1px solid #0f172a; height: 16mm; }
    .signature span { font-size: 10pt; font-weight: 700; }
    footer {
      margin-top: 10mm;
      padding-top: 3mm;
      border-top: 1px solid #cbd5e1;
      color: #64748b;
      font-size: 8.5pt;
      text-align: center;
    }
    @media print {
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <header>
      <div>
        <p class="brand">EWATT Montaj Ekibi</p>
        <p class="doc-title">Çıkış Fişi</p>
      </div>
      <div class="meta">
        <div><span>Fiş No</span><b>${escapeHtml(fis.fisNo)}</b></div>
        <div><span>Tarih</span><b>${escapeHtml(formatDate(fis.tarih))}</b></div>
      </div>
    </header>

    <section class="info">
      <div><span>Müşteri</span><b>${escapeHtml(fis.musteriAdi)}</b></div>
      <div><span>Düzenleyen</span><b>${escapeHtml(fis.olusturan || '—')}</b></div>
      ${note}
    </section>

    ${teslimEden}

    <table>
      <thead>
        <tr>
          <th style="width:10mm" class="center">#</th>
          <th>Ürün / Parça</th>
          ${
            showDeviceColumns
              ? `<th style="width:24mm" class="center">Renk</th>
          <th style="width:18mm" class="center">Miktar</th>
          <th style="width:48mm">Seri No</th>`
              : `<th style="width:22mm" class="center">Miktar</th>`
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

    <footer>
      Bu fiş fiyat bilgisi içermez; KDV hesaplaması yapılmamıştır.
    </footer>
  </div>
</body>
</html>`);
  win.document.close();
  win.focus();

  if (autoPrint) {
    // document.write sonrası load olayı her tarayıcıda tetiklenmeyebilir;
    // yazdırma penceresini kısa bir gecikmeyle doğrudan aç.
    win.setTimeout(() => {
      win.print();
    }, 300);
  }

  return true;
}
