import React, { useEffect, useState } from 'react';
import { FileDown, Printer } from 'lucide-react';
import {
  CIHAZ_SICIL_STILLER,
  downloadCihazSiciliPdfRapor,
  printCihazSiciliRapor,
  type CihazSiciliRapor,
} from './cihazSiciliPdf';
import { btnSecondary, Modal } from './ui';

interface Props {
  open: boolean;
  rapor: CihazSiciliRapor | null;
  onClose: () => void;
}

/**
 * Cihaz Sicili raporunun A4 kurumsal önizlemesi. Önizleme, yazdırma ve PDF
 * aynı HTML/CSS sayfalarını kullandığı için ekranda görülen belge ile çıktı
 * birebir aynıdır.
 */
export const CihazSiciliOnizlemeModal: React.FC<Props> = ({ open, rapor, onClose }) => {
  const [indiriliyor, setIndiriliyor] = useState(false);
  const [hata, setHata] = useState('');

  useEffect(() => {
    if (!open) {
      setIndiriliyor(false);
      setHata('');
    }
  }, [open]);

  if (!open || !rapor) return null;

  const handleIndir = async () => {
    if (indiriliyor) return;
    setIndiriliyor(true);
    setHata('');
    try {
      await downloadCihazSiciliPdfRapor(rapor);
    } catch (error) {
      console.error('[CihazSiciliOnizlemeModal] PDF indirilemedi:', error);
      setHata('PDF indirilemedi. Lütfen tekrar deneyin.');
    } finally {
      setIndiriliyor(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="A4 Kurumsal Rapor Önizleme"
      subtitle={`${rapor.seriNo} · ${rapor.olusturmaZamani}`}
      zIndexClass="z-[100]"
      panelClassName="max-w-5xl"
      headerActions={
        <>
          <button
            type="button"
            onClick={() => printCihazSiciliRapor(rapor)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D70B8] px-3 py-2 text-[11px] sm:text-xs font-black text-white transition-colors hover:bg-[#155a94] cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            Yazdır
          </button>
          <button
            type="button"
            onClick={() => void handleIndir()}
            disabled={indiriliyor}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-[11px] sm:text-xs font-black text-[#0B1F3A] transition-colors hover:bg-[#F1F5FA] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FileDown className="h-4 w-4" />
            {indiriliyor ? 'PDF hazırlanıyor...' : 'PDF İndir'}
          </button>
        </>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <span className="text-[11px] text-gray-400">
            Raporu inceleyip onayladıktan sonra yazdırın veya PDF olarak indirin.
          </span>
          <button type="button" onClick={onClose} className={btnSecondary}>
            Kapat
          </button>
        </div>
      }
    >
      <style>{`
        ${CIHAZ_SICIL_STILLER}
        /* Ekran önizlemesi: aynı HTML, A4 oranında ve yatay kaydırmalı. */
        .sicil-onizleme-sayfa { overflow-x: auto; }
        .sicil-onizleme-sayfa .sicil-page {
          width: 100%;
          min-width: 700px;
          height: auto;
          min-height: 0;
          aspect-ratio: 194 / 281;
          margin: 0 auto;
          page-break-after: auto;
          break-after: auto;
        }
      `}</style>
      <div className="-mx-5 -my-4 min-h-[60vh] bg-[#F1F5FA] px-3 py-5 sm:px-6">
        {hata && (
          <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
            {hata}
          </div>
        )}
        <div className="mx-auto flex w-full max-w-[210mm] flex-col items-center gap-6">
          {rapor.pages.map((sayfa, index) => (
            <div key={index} className="w-full">
              <div className="mb-2 flex items-center justify-between px-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5B6B80]">
                <span>A4 · 210 × 297 mm</span>
                <span>
                  Sayfa {index + 1} / {rapor.pages.length}
                </span>
              </div>
              <div
                className="sicil-onizleme-sayfa rounded-lg border border-slate-300 bg-white shadow-lg"
                // İçerik buildCihazSiciliRapor() tarafından üretilir; tüm kullanıcı
                // verileri escapeHtml ile kaçışlanır, logo veri URL'si olarak gömülür.
                dangerouslySetInnerHTML={{ __html: sayfa }}
              />
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
};
