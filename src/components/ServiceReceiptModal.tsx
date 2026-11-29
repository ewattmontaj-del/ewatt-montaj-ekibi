import React, { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { DeviceRecord } from '../types';
import { getCurrentUser } from '../authService';
import { Printer, X } from 'lucide-react';
import { formatDateTR } from '../utils/dateFormat';
import { EWATT_LOGO_SRC } from '../lib/brand';
import {
  FIS_IMZA_BIR,
  FIS_IMZA_IKI,
  FIS_LOGO_MM,
  FIS_MARKA_ALT_METNI,
  FIS_RENKLER,
  FIS_YAZI_TIPI,
  fisAltBilgiHtml,
  fisMarkaHtml,
} from '../stok/fisOrtakTasarim';
import {
  imzaGorselHtml,
  imzaZamaniHtml,
  type FisImzaVerisi,
} from '../stok/fisImza';
import { getFisImzalar, saveFisImzalar } from '../stok/stokApi';
import { SignatureCaptureSheet } from '../stok/SignatureCaptureSheet';

/** YYYY-AA-GG veya ISO tarihi, fişte GG.AA.YYYY olarak gösterir. */
function tarihGGAAYYYY(deger?: string | null): string {
  return formatDateTR(deger, '-');
}

interface ServiceReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  device: DeviceRecord | null;
}

export const ServiceReceiptModal: React.FC<ServiceReceiptModalProps> = ({
  isOpen,
  onClose,
  device,
}) => {
  // Hook'lar her render'da aynı sırada çağrılmalı; kapalıyken dönüş aşağıda.
  const [imzaDurumu, setImzaDurumu] = useState<{
    key: string;
    veri: FisImzaVerisi | null;
  }>({ key: '', veri: null });
  const [imzaAcik, setImzaAcik] = useState(false);
  const [imzaHata, setImzaHata] = useState('');

  // Daha önce imzalanmış fişler sheet açıldığında hazır gelir.
  useEffect(() => {
    if (!isOpen || !device?.id) {
      setImzaAcik(false);
      setImzaHata('');
      return;
    }
    let iptal = false;
    void getFisImzalar('teknik_servis', [device.id])
      .then((kayitli) => {
        if (!iptal) {
          setImzaDurumu({ key: device.id, veri: kayitli.get(device.id) || null });
        }
      })
      .catch((error) => {
        console.warn('[ServiceReceiptModal] Kayıtlı imzalar okunamadı:', error);
        if (!iptal) setImzaDurumu({ key: device.id, veri: null });
      });
    return () => {
      iptal = true;
    };
  }, [isOpen, device?.id]);

  if (!isOpen || !device) return null;

  // Cihaz değiştiğinde önceki cihazın imzaları kısa süre de olsa görünmesin.
  const imzalar = imzaDurumu.key === device.id ? imzaDurumu.veri : null;

  const seriNo =
    String(device.seriNo || (device as any).serialNumber || '').trim() || '-';
  const musteriAdi =
    String(device.customerName || device.fullName || '').trim() || '-';
  const duzenleyen =
    getCurrentUser()?.fullName?.trim() || 'EWATT Teknik Servis';
  // Cihaz durumu ne olursa olsun imza düzeni sabittir.
  const teslimEden = duzenleyen;
  const teslimAlan = musteriAdi;

  const receiptRef = React.useRef<HTMLDivElement>(null);

  /**
   * Yazdırma tamamen izole bir iframe içinde yapılır: ana uygulama (müşteri
   * kartları, tablolar, modal çerçevesi) yazıcıya asla gönderilmez. iframe
   * belgesi yalnızca fişin kopyasını ve yazdırma stillerini içerir.
   */
  const handlePrint = (imzaParametresi?: FisImzaVerisi | null): boolean => {
    // Teknik Servis Fişi de diğer üç fiş gibi imzasız üretilemez.
    const aktifImzalar = imzaParametresi ?? imzalar;
    if (
      !aktifImzalar?.editorSignatureBase64 ||
      !aktifImzalar?.receiverSignatureBase64
    ) {
      console.warn('[ServiceReceiptModal] İmzasız teknik servis fişi üretimi engellendi.');
      setImzaHata('Yazdırmak için düzenleyen ve teslim alan imzaları gereklidir.');
      return false;
    }

    const kaynak = receiptRef.current;
    if (!kaynak) return false;

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('title', 'Teknik Servis Teslim Fişi');
    iframe.style.cssText =
      'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(iframe);

    const hedefPencere = iframe.contentWindow;
    const hedefBelge = hedefPencere?.document;
    if (!hedefPencere || !hedefBelge) {
      iframe.remove();
      return false;
    }

    // Ana belgenin stillerini (Tailwind, tema paleti ve yazdırma kurallarını)
    // kopyala; fiş birebir aynı görünümle izole belgede basılır.
    const stiller = Array.from(document.styleSheets)
      .map((sayfa) => {
        try {
          return Array.from(sayfa.cssRules)
            .map((kural) => kural.cssText)
            .join('\n');
        } catch {
          // Cross-origin stil sayfaları okunamaz; yoksayılır.
          return '';
        }
      })
      .join('\n');

    const tema = document.documentElement.getAttribute('data-theme') || 'dark';
    hedefBelge.documentElement.setAttribute('data-theme', tema);

    // Modal düğmeleri/çubukları izole belgeye hiç kopyalanmaz; yalnızca fiş.
    const klon = kaynak.cloneNode(true) as HTMLElement;
    klon.querySelectorAll('.receipt-no-print').forEach((dugme) => dugme.remove());

    // Göreli logo/adresleri mutlak yap (iframe about:blank olduğu için).
    const fişHtml = klon.outerHTML.replace(
      /(src|href)="(\/[^"]*)"/g,
      (_eslesme, ozellik: string, yol: string) =>
        `${ozellik}="${new URL(yol, window.location.href).href}"`
    );

    hedefBelge.open();
    hedefBelge.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Teknik Servis Teslim Fişi</title>
  <style>${stiller}</style>
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      max-width: 190mm !important;
      box-sizing: border-box !important;
      height: 281mm !important;
      overflow: hidden !important;
      background: #fff !important;
      font-family: ${FIS_YAZI_TIPI} !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print-receipt-root {
      width: 100% !important;
      max-width: 190mm !important;
      box-sizing: border-box !important;
      margin: 0 auto !important;
    }
    .receipt-no-print { display: none !important; }
    .receipt-card {
      margin: 0 !important;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      width: 100% !important;
      max-width: 190mm !important;
      box-sizing: border-box !important;
    }
    .receipt-content { padding: 0 !important; margin: 0 !important; }
    .receipt-footer .receipt-editor,
    .receipt-footer .receipt-editor b {
      color: ${FIS_RENKLER.muted} !important;
    }
  </style>
</head>
<body><div class="print-receipt-root">${fişHtml}</div></body>
</html>`);
    hedefBelge.close();

    const temizle = () => iframe.remove();
    hedefPencere.addEventListener('afterprint', temizle, { once: true });
    window.setTimeout(temizle, 30000);
    window.setTimeout(() => {
      hedefPencere.focus();
      hedefPencere.print();
    }, 50);
    return true;
  };

  /** Yazdır / Fişi Yazdır butonları doğrudan yazdırmaz; önce imza ister. */
  const imzaIste = () => {
    setImzaHata('');
    setImzaAcik(true);
  };

  const handleImzaOnay = async (veri: FisImzaVerisi) => {
    try {
      // Kayıt başarısız olursa fiş yazdırılmaz; sheet açık kalır ve hata gösterilir.
      await saveFisImzalar('teknik_servis', device.id, veri);
    } catch (error) {
      const mesaj = error instanceof Error ? error.message : 'İmzalar kaydedilemedi.';
      setImzaHata(mesaj);
      throw error;
    }

    setImzaHata('');
    // DOM'daki imza kutuları güncellenmeden yazdırmaya geçilmesin.
    flushSync(() => setImzaDurumu({ key: device.id, veri }));
    setImzaAcik(false);
    handlePrint(veri);
  };

  const logoSrc = EWATT_LOGO_SRC;

  return (
    <>
      <div className="service-receipt-print fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 print:p-0 print:bg-white print:fixed print:inset-0">
      <style>{`
        @page { size: A4 portrait; margin: 8mm; }
        @media print {
          .service-receipt-print {
            position: static !important;
            display: block !important;
            inset: auto !important;
            height: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            background: #fff !important;
            overflow: visible !important;
          }
          .service-receipt-print .receipt-no-print { display: none !important; }
          .service-receipt-print .receipt-card {
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            width: 100% !important;
            max-width: 190mm !important;
            box-sizing: border-box !important;
            overflow: visible !important;
          }
          .service-receipt-print .receipt-content {
            padding: 0 !important;
            margin: 0 !important;
            font-family: ${FIS_YAZI_TIPI} !important;
            font-size: 10pt !important;
            line-height: 1.25 !important;
            color: ${FIS_RENKLER.lacivert} !important;
          }
          .service-receipt-print .receipt-content > * + * { margin-top: 2mm !important; }
          .service-receipt-print .receipt-header { padding-top: 0 !important; }
          .service-receipt-print .receipt-header .receipt-logo {
            height: ${FIS_LOGO_MM}mm !important;
            width: ${FIS_LOGO_MM}mm !important;
            object-fit: contain !important;
          }
          .service-receipt-print .receipt-header .brand-sub {
            margin-top: 0.5mm !important;
            font-size: 7.5pt !important;
          }
          .service-receipt-print .receipt-header h2 {
            font-size: 16pt !important;
            margin-top: 1mm !important;
            color: ${FIS_RENKLER.lacivert} !important;
          }
          .service-receipt-print .receipt-section > * + * { margin-top: 1.5mm !important; }
          .service-receipt-print .receipt-section .p-3 { padding: 1.5mm 2mm !important; }
          .service-receipt-print .receipt-section span,
          .service-receipt-print .receipt-section b { font-size: 9pt !important; }
          .service-receipt-print .receipt-signatures {
            padding-top: 3mm !important;
            padding-bottom: 1mm !important;
            margin-top: 2mm !important;
          }
          .service-receipt-print .receipt-signatures .space-y-10 > * + * { margin-top: 0 !important; }
          .service-receipt-print .receipt-signatures .border-b { min-height: 12mm !important; }
          .service-receipt-print .receipt-signatures .text-sm { font-size: 9.5pt !important; }
          .service-receipt-print .receipt-footer { padding-top: 1mm !important; }
          .service-receipt-print .receipt-footer p {
            margin-top: 0.5mm !important;
            font-size: 8pt !important;
          }
        }
        /* İmzalar mevcut kutuların içinde ortalı, en-boy oranı korunur. */
        .receipt-signatures .sign-image {
          display: block !important;
          max-width: 100% !important;
          max-height: 12mm !important;
          width: auto !important;
          height: auto !important;
          margin: 1mm auto 0 !important;
          object-fit: contain !important;
        }
        .receipt-signatures .sign-hint {
          font-size: 8.5pt !important;
          color: ${FIS_RENKLER.muted} !important;
        }
        .receipt-signatures .sign-time {
          margin-top: 1mm !important;
          font-size: 7.5pt !important;
          color: ${FIS_RENKLER.muted} !important;
        }
        .service-receipt-print .receipt-footer .receipt-editor,
        .service-receipt-print .receipt-footer .receipt-editor b {
          color: ${FIS_RENKLER.muted} !important;
        }
      `}</style>
      {imzaHata && (
        <div className="receipt-no-print fixed left-1/2 top-3 z-[60] max-w-md -translate-x-1/2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 shadow-lg">
          {imzaHata}
        </div>
      )}
      <div
        ref={receiptRef}
        className="receipt-card bg-white rounded-2xl max-w-xl w-full max-h-[calc(100dvh-24px)] sm:max-h-none overflow-y-auto sm:overflow-hidden shadow-2xl border border-[#CFDCEB] my-6 print:m-0 print:border-none print:shadow-none print:w-full print:max-w-none print:max-h-none print:overflow-visible"
        style={{ fontFamily: FIS_YAZI_TIPI, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
      >
        {/* Modal Controls (Hidden in Print) */}
        <div className="receipt-no-print bg-[#FAFCFF] px-5 py-3.5 border-b border-[#CFDCEB] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-[#0B1F3A]">
              Teknik Servis Teslim Fişi
            </span>
            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white text-[#0B1F3A] border border-[#CFDCEB]">
              {device.trackingCode}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={imzaIste}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#1D70B8] hover:bg-[#155a94] text-white text-xs sm:text-sm font-black rounded-xl transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Yazdır</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-[#5B6B80] hover:text-[#0B1F3A] rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PRINTABLE RECEIPT CONTENT */}
        <div
          className="receipt-content p-6 sm:p-8 space-y-5 text-[#0B1F3A] print:p-8"
          style={{ fontFamily: FIS_YAZI_TIPI, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
        >
          {/* 1. EN ÜSTTE ORTADA LOGO + KURUMSAL BAŞLIK */}
          <div className="receipt-header text-center flex flex-col items-center justify-center pt-2">
            <div className="flex items-center justify-center gap-3 mb-1">
              <img
                src={logoSrc}
                alt="EWatt Logo"
                className="receipt-logo h-[24mm] w-[24mm] object-contain rounded-md bg-white border border-[#DCE6F2]"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              />
            </div>
            <div className="flex flex-col items-center text-center mt-1 select-none">
              <div
                className="whitespace-nowrap leading-normal py-0.5 text-xs sm:text-sm font-extrabold tracking-tight text-[#0B1F3A]"
                dangerouslySetInnerHTML={{ __html: fisMarkaHtml() }}
              />
              <div className="mt-0.5 text-[10px] font-semibold tracking-[0.14em] text-[#5B6B80]">
                {FIS_MARKA_ALT_METNI}
              </div>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-[#0B1F3A] mt-1.5 tracking-tight uppercase">
              TEKNİK SERVİS TESLİM FİŞİ
            </h2>
          </div>

          {/* LOGONUN ALTINDA İNCE ÇİZGİ */}
          <div className="w-full my-2" style={{ height: 1, background: '#CBD8E8' }}></div>

          {/* FİŞ BİLGİLERİ — yuvarlatılmış açık gri-mavi bilgi kutuları */}
          <div className="receipt-section space-y-3 text-sm">
            {/* Takip Kodu ve Durum */}
            <div
              className="flex items-center justify-between p-3 rounded-xl border border-[#CFDCEB] bg-[#FAFCFF]"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
            >
              <div>
                <span className="text-xs font-bold uppercase text-[#5B6B80] block">
                  Servis Takip Kodu
                </span>
                <span className="font-mono text-xl sm:text-2xl font-black block break-words" style={{ color: '#1D70B8' }}>
                  {device.trackingCode}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block">
                  Servis Durumu
                </span>
                <span className="font-black text-sm block" style={{ color: '#1D70B8' }}>
                  {device.status}
                </span>
              </div>
            </div>

            {/* Müşteri Ad Soyad ve Telefon */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Müşteri Ad Soyad
                </span>
                <span className="font-black text-[#0B1F3A] text-base block">
                  {device.fullName}
                </span>
              </div>

              <div className="p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Telefon
                </span>
                <span className="font-bold text-[#0B1F3A] text-base block">
                  {device.phone}
                </span>
              </div>
            </div>

            {/* Cihaz / Marka-Model / Seri No */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
              <div className="min-w-0 p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Cihaz
                </span>
                <span className="font-black text-[#0B1F3A] text-sm sm:text-base block break-words">
                  {device.device}
                </span>
              </div>

              <div className="min-w-0 p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Marka / Model
                </span>
                <span className="font-bold text-[#0B1F3A] text-sm sm:text-base block break-words">
                  {device.brandModel || '-'}
                </span>
              </div>

              <div className="min-w-0 p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Seri No
                </span>
                <span className="font-mono font-black text-[#0B1F3A] text-sm sm:text-base block break-words">
                  {seriNo}
                </span>
              </div>
            </div>

            {/* Garanti Durumu & Ücret */}
            <div className="p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB] flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-[#5B6B80]">
                Garanti Durumu
              </span>
              <span
                className="font-black text-sm px-3 py-1 bg-white rounded-lg border border-[#CFDCEB] text-[#0B1F3A]"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              >
                {device.warrantyStatus || 'Garanti Kapsamında'}
              </span>
            </div>

            {device.warrantyStatus === 'Ücretli' && device.feeAmount !== undefined && device.feeAmount > 0 && (
              <div
                className="p-3 bg-[#EAF3FB] rounded-xl border border-[#CFDCEB] flex items-center justify-between"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              >
                <span className="text-xs font-bold uppercase" style={{ color: '#1D70B8' }}>
                  Onarım Ücret Tutarı
                </span>
                <span className="font-mono text-lg font-black" style={{ color: '#1D70B8' }}>
                  {device.feeAmount} ₺
                </span>
              </div>
            )}

            {/* Müşterinin Söylediği Arıza */}
            <div className="p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
              <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-1">
                Müşterinin Söylediği Arıza
              </span>
              <p className="font-medium text-[#0B1F3A] text-sm leading-relaxed">
                {device.complaint}
              </p>
            </div>

            {/* Bizim Değiştirdiğimiz Parçalar */}
            <div className="p-3 bg-white rounded-xl border border-[#CFDCEB]">
              <span className="text-xs font-bold uppercase block mb-1" style={{ color: '#1D70B8' }}>
                Bizim Değiştirdiğimiz Parçalar
              </span>
              <p className="font-bold text-[#0B1F3A] text-sm leading-relaxed">
                {device.replacedParts && device.replacedParts.trim() ? device.replacedParts : '-'}
              </p>
            </div>

            {/* 2 Tarih: Teslim Alınma & Teslim Edildi */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Teslim Alınma Tarihi
                </span>
                <span className="font-bold text-[#0B1F3A] text-base block">
                  {tarihGGAAYYYY(device.receivedDate)}
                </span>
              </div>

              <div className="p-3 bg-[#FAFCFF] rounded-xl border border-[#CFDCEB]">
                <span className="text-xs font-bold uppercase text-[#5B6B80] block mb-0.5">
                  Teslim Edildi Tarihi
                </span>
                <span className="font-bold text-[#0B1F3A] text-base block">
                  {tarihGGAAYYYY(device.deliveredDate)}
                </span>
              </div>
            </div>
          </div>

          {/* İMZA YERLERİ: Cihaz Sicili ve Stok Çıkış Fişi ile aynı düzen */}
          <div className="receipt-signatures pt-6 pb-2 border-t border-dashed border-[#CFDCEB]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8 text-center text-xs">
              <div className="space-y-10">
                <span className="font-bold text-[#0B1F3A] uppercase tracking-wider block">
                  {FIS_IMZA_BIR}
                </span>
                <div className="border-b border-dotted w-3/4 mx-auto pb-1" style={{ borderColor: '#7B8CA3' }}>
                  <div className="font-black text-[#0B1F3A] text-sm break-words">
                    {teslimEden}
                  </div>
                  <div
                    dangerouslySetInnerHTML={{
                      __html: imzaGorselHtml(
                        imzalar?.editorSignatureBase64,
                        'Düzenleyen imzası'
                      ),
                    }}
                  />
                  <div
                    dangerouslySetInnerHTML={{
                      __html: imzaZamaniHtml(imzalar?.signedAt),
                    }}
                  />
                </div>
              </div>

              <div className="space-y-10">
                <span className="font-bold text-[#0B1F3A] uppercase tracking-wider block">
                  {FIS_IMZA_IKI}
                </span>
                <div className="border-b border-dotted w-3/4 mx-auto pb-1" style={{ borderColor: '#7B8CA3' }}>
                  <div className="font-black text-[#0B1F3A] text-sm break-words">
                    {teslimAlan}
                  </div>
                  <div
                    dangerouslySetInnerHTML={{
                      __html: imzaGorselHtml(
                        imzalar?.receiverSignatureBase64,
                        'Teslim alan imzası'
                      ),
                    }}
                  />
                  <div
                    dangerouslySetInnerHTML={{
                      __html: imzaZamaniHtml(imzalar?.signedAt),
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* EN ALTTA KURUMSAL ALT BİLGİ + DÜZENLEYEN + SAYFA */}
          <div className="receipt-footer text-center pt-2 border-t border-[#CFDCEB] space-y-1">
            <div
              className="text-[11px] sm:text-xs leading-snug"
              dangerouslySetInnerHTML={{ __html: fisAltBilgiHtml() }}
            />
            <p className="receipt-editor text-[10px] text-[#5B6B80]">
              Düzenleyen:{' '}
              <b className="receipt-editor font-bold text-[#0B1F3A]">
                {duzenleyen}
              </b>
            </p>
            <p className="text-[9px] font-bold text-[#5B6B80]">Sayfa 1 / 1</p>
          </div>
        </div>

        {/* Modal Footer (Hidden in Print) */}
        <div className="receipt-no-print bg-[#FAFCFF] px-6 py-3.5 border-t border-[#CFDCEB] flex items-center justify-between">
          <span className="text-xs text-[#5B6B80]">
            Yazdırırken logonuz ve başlıklarınız renkli çıkar.
          </span>
          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              className="px-4 py-2 bg-white hover:bg-[#F1F5FA] text-[#0B1F3A] text-xs sm:text-sm font-bold rounded-xl border border-[#CFDCEB] transition-colors cursor-pointer"
            >
              Kapat
            </button>
            <button
              onClick={imzaIste}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#1D70B8] hover:bg-[#155a94] text-white text-xs sm:text-sm font-black rounded-xl transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Fişi Yazdır</span>
            </button>
          </div>
        </div>
      </div>
      </div>

      <SignatureCaptureSheet
        open={imzaAcik}
        editorName={duzenleyen}
        receiverName={teslimAlan}
        initialSignatures={imzalar}
        onClose={() => {
          setImzaAcik(false);
          setImzaHata('');
        }}
        onConfirm={handleImzaOnay}
      />
    </>
  );
};
