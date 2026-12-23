// Stok çıkış / giriş / üretim / parça çıkış fişleri için yazdırılabilir sayfa.
// Harici paket kullanılmaz; tarayıcının "Yazdır > PDF olarak kaydet"
// özelliğiyle çıktı alınır.
// Kurumsal tasarım sabitleri src/stok/fisOrtakTasarim.ts içinde; Cihaz Sicili
// ve Teknik Servis Fişi aynı paleti ve başlık düzenini kullanır.

import { getCurrentUser } from '../authService';
import { formatDateTR } from '../utils/dateFormat';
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

export type FisTuru = 'Çıkış Fişi' | 'Parça Çıkışı' | 'Üretim Fişi' | 'Giriş Fişi';

export interface FisItem {
  ad: string;
  renk?: string | null;
  miktar: number;
  seriNo?: string | null;
  /** Parça kodu (PCB-...) veya cihaz seri no (EWA-...) için tek kaynak. */
  kod?: string | null;
  birim?: string | null;
}

export interface FisData {
  fisNo: string;
  tarih: string;
  musteriAdi: string;
  musteriTelefon?: string | null;
  musteriBilgi?: string | null;
  notMetni?: string | null;
  /** Kayıtlı düzenleyen. Müşteri adıyla aynıysa oturum personeline düşülür. */
  olusturan?: string | null;
  /** Giriş / üretim fişlerinde teslim eden tedarikçi veya üretim birimi. */
  teslimEden?: string | null;
  tedarikci?: string | null;
  fisTuru?: FisTuru;
  /**
   * Eski cihaz çıkışı şablonundan kalan alan; yeni tabloda renk ayrı sütun
   * açılmaz, ürün satırının altında bilgi olarak gösterilir.
   */
  showDeviceColumns?: boolean;
  items: FisItem[];
  /** PDF üretiminden önce alınan dijital imzalar (fis_imzalar tablosundan). */
  editorSignatureBase64?: string | null;
  receiverSignatureBase64?: string | null;
  signedAt?: string | null;
  signedByName?: string | null;
}

/** FisData üzerindeki imza alanlarını tek tipe indirger. */
function fisImzalari(fis: FisData): FisImzaVerisi | null {
  if (!fis.editorSignatureBase64 && !fis.receiverSignatureBase64) return null;
  return {
    editorSignatureBase64: fis.editorSignatureBase64 || '',
    receiverSignatureBase64: fis.receiverSignatureBase64 || '',
    signedAt: fis.signedAt || '',
    signedByName: fis.signedByName || '',
  };
}

const LOGO_URL = EWATT_LOGO_SRC;

function temiz(value?: string | null): string {
  return String(value ?? '').trim();
}

function escapeHtml(value: unknown): string {
  return temiz(value as string | null | undefined)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function ayniAd(a?: string | null, b?: string | null): boolean {
  const bir = temiz(a).toLocaleLowerCase('tr-TR');
  const iki = temiz(b).toLocaleLowerCase('tr-TR');
  return Boolean(bir && iki && bir === iki);
}

/** Tarih her durumda GG.AA.YYYY; bozuk/boş değerler '—' olur. */
export function formatFisDate(value?: string | null): string {
  return formatDateTR(temiz(value) || null, '—');
}

function fisTuruBul(fis: FisData): FisTuru {
  if (fis.fisTuru) return fis.fisTuru;
  // Eski parça çıkış fişleri showDeviceColumns: false ile yazılır.
  if (fis.showDeviceColumns === false) return 'Parça Çıkışı';
  return 'Çıkış Fişi';
}

/** Ortalanmış büyük fiş başlığı; Teknik Servis Fişi ile aynı tipografi. */
function fisBasligi(tur: FisTuru): string {
  if (tur === 'Parça Çıkışı') return 'PARÇA ÇIKIŞ FİŞİ';
  if (tur === 'Üretim Fişi') return 'ÜRETİM FİŞİ';
  if (tur === 'Giriş Fişi') return 'STOK GİRİŞ FİŞİ';
  return 'STOK ÇIKIŞ FİŞİ';
}

/**
 * Fişi yeni sekmede açar. Varsayılan olarak önce önizleme gösterilir;
 * kullanıcı araç çubuğundaki "Yazdır / PDF" butonuna basınca yazdırma açılır.
 * Popup engellenirse false döner.
 */
export function printFis(fis: FisData, options?: { autoPrint?: boolean }): boolean {
  const win = window.open('', '_blank', 'width=920,height=1000');
  if (!win) return false;

  const autoPrint = options?.autoPrint === true;
  const logoUrl = new URL(LOGO_URL, window.location.href).href;
  const fisTuru = fisTuruBul(fis);
  const baslik = fisBasligi(fisTuru);
  const cikisFisiMi = fisTuru === 'Çıkış Fişi' || fisTuru === 'Parça Çıkışı';

  const musteriAdi = temiz(fis.musteriAdi);
  const alici = musteriAdi || '—';
  const aliciBilgi = musteriAdi
    ? [temiz(fis.musteriTelefon), temiz(fis.musteriBilgi)].filter(Boolean).join(' · ')
    : '';

  // Müşteri adı düzenleyen olarak görünmesin: kayıtlı ad geçerliyse o,
  // değilse oturumdaki personel, o da yoksa kurumsal varsayılan.
  const kayitliDuzenleyen = temiz(fis.olusturan);
  const oturumPersoneli = temiz(getCurrentUser()?.fullName);
  const duzenleyen =
    (kayitliDuzenleyen &&
    kayitliDuzenleyen !== '—' &&
    !ayniAd(kayitliDuzenleyen, fis.musteriAdi)
      ? kayitliDuzenleyen
      : '') ||
    oturumPersoneli ||
    'EWATT Teknik Servis';

  // İmza blokları Cihaz Sicili ve Teknik Servis Fişi ile aynı: ad + (İmza).
  const tedarikci = temiz(fis.tedarikci) || temiz(fis.teslimEden);
  const teslimEden = cikisFisiMi ? duzenleyen : tedarikci || 'Tedarikçi';
  const teslimAlan = cikisFisiMi ? musteriAdi || '—' : duzenleyen;
  const imzalar = fisImzalari(fis);
  // Stok/Parça çıkış fişleri imzasız üretilemez (diğer fiş türleri etkilenmez).
  if (
    cikisFisiMi &&
    (!imzalar?.editorSignatureBase64 || !imzalar?.receiverSignatureBase64)
  ) {
    console.warn('[fisYazdir] İmzasız çıkış fişi üretimi engellendi.');
    win.close();
    return false;
  }

  const toplamAdet = fis.items.reduce(
    (toplam, item) => toplam + (Number(item.miktar) || 0),
    0
  );

  const rows = fis.items
    .map((item, index) => {
      const kod = temiz(item.kod) || temiz(item.seriNo) || '-';
      const birim = temiz(item.birim) || 'Adet';
      const renk = temiz(item.renk);
      return `<tr>
        <td class="center">${index + 1}</td>
        <td class="mono code">${escapeHtml(kod)}</td>
        <td>
          <div>${escapeHtml(item.ad || '-')}</div>
          ${renk && renk !== '—' ? `<div class="renk">Renk: ${escapeHtml(renk)}</div>` : ''}
        </td>
        <td class="center nowrap">${Number(item.miktar) || 0} ${escapeHtml(birim)}</td>
      </tr>`;
    })
    .join('');

  const emptyRow = fis.items.length
    ? ''
    : `<tr><td colspan="4" class="center muted">Kalem bulunamadı</td></tr>`;
  const summaryRow = `<tr class="summary">
    <td colspan="3">Toplam kalem: <b>${fis.items.length}</b></td>
    <td class="center nowrap">Toplam: <b>${toplamAdet} Adet</b></td>
  </tr>`;

  const not = temiz(fis.notMetni);
  const notRow = not
    ? `<div class="box-row box-note"><span>Not</span><b>${escapeHtml(not)}</b></div>`
    : '';
  const aliciBilgiRow = aliciBilgi
    ? `<div class="box-sub">${escapeHtml(aliciBilgi)}</div>`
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
  <title>${escapeHtml(fis.fisNo)} · EWatt ${escapeHtml(baslik)}</title>
  <style>
    :root {
      --kirmizi: ${FIS_RENKLER.kirmizi};
      --mavi: ${FIS_RENKLER.mavi};
      --kurumsal: ${FIS_RENKLER.kurumsalMavi};
      --lacivert: ${FIS_RENKLER.lacivert};
      --acik-kutu: ${FIS_RENKLER.acikKutu};
      --kutu-cerceve: ${FIS_RENKLER.kutuCerceve};
      --tablo-cerceve: ${FIS_RENKLER.tabloCerceve};
      --zebra: ${FIS_RENKLER.zebra};
      --ozet: ${FIS_RENKLER.ozet};
      --muted: ${FIS_RENKLER.muted};
      --imza-cizgi: ${FIS_RENKLER.imzaCizgi};
    }
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: ${FIS_YAZI_TIPI};
      color: var(--lacivert);
      background: #fff;
      font-size: 10pt;
    }
    .sheet { max-width: 194mm; margin: 0 auto; }
    .doc-header {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding-top: 1mm;
    }
    .doc-header .logo {
      width: ${FIS_LOGO_MM}mm;
      height: ${FIS_LOGO_MM}mm;
      object-fit: contain;
      border: 1px solid #dce6f2;
      border-radius: 3mm;
      background: #fff;
    }
    .brand-main {
      margin-top: 2mm;
      font-size: 11pt;
      font-weight: 800;
      letter-spacing: 0.2px;
      line-height: 1.25;
      color: var(--lacivert);
      white-space: nowrap;
    }
    .brand-sub {
      margin-top: 0.8mm;
      font-size: 7.5pt;
      font-weight: 600;
      letter-spacing: 1.1px;
      color: var(--muted);
      white-space: nowrap;
    }
    .doc-title {
      margin-top: 2.5mm;
      font-size: 16pt;
      font-weight: 900;
      letter-spacing: 0.4px;
      color: var(--lacivert);
      text-transform: uppercase;
    }
    .header-rule { height: 1px; background: #cbd8e8; margin: 3mm 0 4mm; }
    .info-box {
      display: grid;
      grid-template-columns: 1fr 1fr 1.15fr;
      gap: 2mm;
      margin-bottom: 4mm;
    }
    .box-row {
      background: var(--acik-kutu);
      border: 1px solid var(--kutu-cerceve);
      border-radius: 2mm;
      padding: 2mm 2.5mm;
      display: flex;
      flex-direction: column;
      gap: 0.5mm;
      min-width: 0;
    }
    .box-row span { color: var(--muted); font-size: 8pt; font-weight: 700; }
    .box-row b { font-size: 9.5pt; color: var(--lacivert); line-height: 1.3; }
    .box-row .box-badge {
      align-self: flex-start;
      background: var(--kurumsal);
      color: #fff;
      font-size: 8.5pt;
      font-weight: 800;
      padding: 0.6mm 2.5mm;
      border-radius: 1.5mm;
    }
    .box-sub { font-size: 7.5pt; color: var(--muted); font-weight: 600; }
    .box-note { grid-column: 1 / -1; }
    .mono, .code { font-family: Consolas, 'Courier New', monospace; }
    .code { font-size: 9pt; font-weight: 800; }
    table.items { width: 100%; border-collapse: collapse; margin-top: 1mm; }
    table.items th, table.items td {
      border: 1px solid var(--tablo-cerceve);
      padding: 2mm 2mm;
      vertical-align: top;
    }
    table.items th {
      background: var(--kurumsal);
      color: #fff;
      font-size: 8.5pt;
      text-align: left;
      font-weight: 800;
    }
    table.items td { font-size: 9.5pt; color: var(--lacivert); }
    table.items tbody tr:nth-child(even) { background: var(--zebra); }
    table.items tr.summary { background: var(--ozet); font-size: 9pt; }
    table.items tr.summary td { font-weight: 700; }
    .center { text-align: center; }
    .nowrap { white-space: nowrap; }
    .muted { color: var(--muted); }
    .renk { margin-top: 0.5mm; font-size: 7.5pt; color: var(--muted); font-weight: 600; }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24mm;
      margin-top: 12mm;
    }
    .signature { text-align: center; }
    .signature .role {
      display: block;
      font-size: 9pt;
      font-weight: 800;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      color: var(--lacivert);
      margin-bottom: 1.5mm;
    }
    .signature .sign-box {
      border-bottom: 1px dotted var(--imza-cizgi);
      padding-bottom: 1mm;
      min-height: 12mm;
    }
    .signature .sign-name {
      font-size: 10pt;
      font-weight: 800;
      color: var(--lacivert);
      line-height: 1.3;
      word-break: break-word;
    }
    .signature .sign-hint { font-size: 8.5pt; color: var(--muted); }
    .signature .sign-image {
      display: block; margin: 0 auto; max-width: 100%; max-height: 11mm;
      width: auto; height: auto; object-fit: contain;
    }
    .signature .sign-time { margin-top: 1mm; font-size: 7.5pt; color: var(--muted); }
    footer {
      margin-top: 8mm;
      padding-top: 2mm;
      border-top: 1.5px solid var(--kurumsal);
      color: #41546d;
      text-align: center;
    }
    .footer-brand {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 1.5mm;
      font-size: 9pt;
      line-height: 1.4;
    }
    .footer-editor { margin-top: 1mm; font-size: 8.5pt; color: var(--muted); }
    .footer-editor b { color: var(--lacivert); }
    .footer-page { margin-top: 0.5mm; font-size: 8pt; font-weight: 700; color: var(--muted); }
  </style>
</head>
<body>
  <div class="sheet" data-fis-no="${escapeHtml(fis.fisNo)}" data-fis-turu="${escapeHtml(fisTuru)}">
    <header class="doc-header">
      <img class="logo" src="${escapeHtml(logoUrl)}" alt="EWatt Logo" />
      <div class="brand-main">${fisMarkaHtml()}</div>
      <div class="brand-sub">${FIS_MARKA_ALT_METNI}</div>
      <div class="doc-title">${escapeHtml(baslik)}</div>
    </header>
    <div class="header-rule"></div>

    <section class="info-box">
      <div class="box-row"><span>Fiş No</span><b class="mono">${escapeHtml(fis.fisNo || '—')}</b></div>
      <div class="box-row"><span>Tarih</span><b>${escapeHtml(formatFisDate(fis.tarih))}</b></div>
      <div class="box-row"><span>İşlem Türü</span><span class="box-badge">${escapeHtml(fisTuru)}</span></div>
      <div class="box-row"><span>Düzenleyen</span><b>${escapeHtml(duzenleyen)}</b></div>
      <div class="box-row">
        <span>Müşteri / Alıcı</span>
        <b>${escapeHtml(alici)}</b>
        ${aliciBilgiRow}
      </div>
      ${notRow}
    </section>

    <table class="items">
      <thead>
        <tr>
          <th style="width:12mm" class="center">#</th>
          <th style="width:46mm">Kod / Seri No</th>
          <th>Ürün / Parça</th>
          <th style="width:30mm" class="center">Miktar / Birim</th>
        </tr>
      </thead>
      <tbody>
        ${emptyRow}
        ${rows}
        ${summaryRow}
      </tbody>
    </table>

    <div class="signatures">
      <div class="signature">
        <span class="role">${FIS_IMZA_BIR}</span>
        <div class="sign-box">
          <div class="sign-name">${escapeHtml(teslimEden)}</div>
          ${imzaGorselHtml(imzalar?.editorSignatureBase64, 'Düzenleyen imzası')}
        </div>
        ${imzaZamaniHtml(imzalar?.signedAt)}
      </div>
      <div class="signature">
        <span class="role">${FIS_IMZA_IKI}</span>
        <div class="sign-box">
          <div class="sign-name">${escapeHtml(teslimAlan)}</div>
          ${imzaGorselHtml(imzalar?.receiverSignatureBase64, 'Teslim alan imzası')}
        </div>
        ${imzaZamaniHtml(imzalar?.signedAt)}
      </div>
    </div>

    <footer>
      <div class="footer-brand">${fisAltBilgiHtml()}</div>
      <p class="footer-editor">Düzenleyen: <b>${escapeHtml(duzenleyen)}</b></p>
      <p class="footer-page">Sayfa 1 / 1</p>
    </footer>
  </div>
  ${printScript}
</body>
</html>`);
  win.document.close();
  win.focus();

  return true;
}
