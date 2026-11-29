import React, { useEffect, useState } from 'react';
import { FileDown, Printer } from 'lucide-react';
import {
  CIHAZ_SICIL_STILLER,
  buildCihazSiciliRapor,
  downloadCihazSiciliPdfRapor,
  printCihazSiciliRapor,
  type CihazSiciliPdfData,
  type CihazSiciliRapor,
} from './cihazSiciliPdf';
import type { FisImzaVerisi } from './fisImza';
import { saveFisImzalar } from './stokApi';
import { SignatureCaptureSheet } from './SignatureCaptureSheet';
import { btnSecondary, Modal } from './ui';

interface Props {
  open: boolean;
  rapor: CihazSiciliRapor | null;
  /** İmzalı raporu yeniden üretmek için orijinal sicil verisi. */
  data: CihazSiciliPdfData;
  editorName: string;
  receiverName: string;
  onClose: () => void;
}

type BekleyenIslem = 'print' | 'pdf' | null;

/**
 * Cihaz Sicili raporunun A4 kurumsal önizlemesi. Önizleme, yazdırma ve PDF
 * aynı HTML/CSS sayfalarını kullandığı için ekranda görülen belge ile çıktı
 * birebir aynıdır. Yazdırma/PDF öncesinde dijital imza zorunludur.
 */
export const CihazSiciliOnizlemeModal: React.FC<Props> = ({
  open,
  rapor,
  data,
  editorName,
  receiverName,
  onClose,
}) => {
  const [aktifRapor, setAktifRapor] = useState<CihazSiciliRapor | null>(rapor);
  const [indiriliyor, setIndiriliyor] = useState(false);
  const [hata, setHata] = useState('');
  const [imzaAcik, setImzaAcik] = useState(false);
  const [bekleyenIslem, setBekleyenIslem] = useState<BekleyenIslem>(null);

  useEffect(() => {
    setAktifRapor(rapor);
    if (!open) {
      setIndiriliyor(false);
      setHata('');
      setImzaAcik(false);
      setBekleyenIslem(null);
    }
  }, [open, rapor]);

  if (!open || !aktifRapor) return null;

  /** PDF/yazdırma doğrudan çağrılmaz; önce imza sheet'i açılır. */
  const imzaIste = (islem: Exclude<BekleyenIslem, null>) => {
    setHata('');
    setBekleyenIslem(islem);
    setImzaAcik(true);
  };

  const handleImzaOnay = async (imzalar: FisImzaVerisi) => {
    const islem = bekleyenIslem;
    if (!islem) return;

    // İmza önce veritabanına kalıcı yazılır; başarısızsa PDF üretilmez.
    await saveFisImzalar('cihaz_sicil', aktifRapor.seriNo, imzalar);

    const imzaliRapor = await buildCihazSiciliRapor({ ...data, imzalar });
    setAktifRapor(imzaliRapor);
    setImzaAcik(false);
    setBekleyenIslem(null);

    if (islem === 'print') {
      printCihazSiciliRapor(imzaliRapor);
      return;
    }

    setIndiriliyor(true);
    setHata('');
    try {
      await downloadCihazSiciliPdfRapor(imzaliRapor);
    } catch (error) {
      console.error('[CihazSiciliOnizlemeModal] PDF indirilemedi:', error);
      setHata('PDF indirilemedi. Lütfen tekrar deneyin.');
    } finally {
      setIndiriliyor(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="A4 Kurumsal Rapor Önizleme"
        subtitle={`${aktifRapor.seriNo} · ${aktifRapor.olusturmaZamani}`}
        zIndexClass="z-[100]"
        panelClassName="max-w-5xl"
        headerActions={
          <>
            <button
              type="button"
              onClick={() => imzaIste('print')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D70B8] px-3 py-2 text-[11px] sm:text-xs font-black text-white transition-colors hover:bg-[#155a94] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              Yazdır
            </button>
            <button
              type="button"
              onClick={() => imzaIste('pdf')}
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
              Raporu inceleyip onayladıktan sonra dijital imzanızı atın; ardından yazdırın veya PDF
              olarak indirin.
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
            {aktifRapor.pages.map((sayfa, index) => (
              <div key={index} className="w-full">
                <div className="mb-2 flex items-center justify-between px-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5B6B80]">
                  <span>A4 · 210 × 297 mm</span>
                  <span>
                    Sayfa {index + 1} / {aktifRapor.pages.length}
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

      <SignatureCaptureSheet
        open={imzaAcik}
        editorName={editorName}
        receiverName={receiverName}
        initialSignatures={aktifRapor.imzalar}
        onClose={() => {
          setImzaAcik(false);
          setBekleyenIslem(null);
        }}
        onConfirm={handleImzaOnay}
      />
    </>
  );
};
