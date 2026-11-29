import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eraser, PenLine, ShieldCheck } from 'lucide-react';
import SignaturePad from 'signature_pad';
import { FisImzaVerisi, imzaSahibiAdi } from './fisImza';
import { btnPrimary, btnSecondary, Modal } from './ui';

type Taraf = 'editor' | 'receiver';

interface Props {
  open: boolean;
  /** Fişteki Düzenleyen / Yetkili adı. */
  editorName: string;
  /** Fişteki Teslim Alan / Müşteri adı. */
  receiverName: string;
  /** Daha önce kaydedilmiş imzalar; sheet açıldığında canvas'a geri yüklenir. */
  initialSignatures?: FisImzaVerisi | null;
  onClose: () => void;
  /** Yalnızca iki imza da tamamlandığında çağrılır; PDF üretimi buradan sonra yapılır. */
  onConfirm: (data: FisImzaVerisi) => void | Promise<void>;
}

const CANVAS_YUKSEKLIGI_PX = 190;

/**
 * Stok Çıkış Fişi, Parça Çıkış Fişi ve Cihaz Sicili için TEK imza alma ekranı.
 * İki sekme, iki bağımsız canvas ve bağımsız tamamlandı durumu vardır.
 * İmzalar data URL (PNG/base64) olarak dışarı verilir; kaydetme/PDF üretimi
 * çağıran ekranın sorumluluğundadır.
 */
export const SignatureCaptureSheet: React.FC<Props> = ({
  open,
  editorName,
  receiverName,
  initialSignatures,
  onClose,
  onConfirm,
}) => {
  const [aktif, setAktif] = useState<Taraf>('editor');
  const [tamamlandi, setTamamlandi] = useState<Record<Taraf, boolean>>({
    editor: false,
    receiver: false,
  });
  const [uyari, setUyari] = useState('');
  const [kaydediliyor, setKaydediliyor] = useState(false);

  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const receiverCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const editorPadRef = useRef<SignaturePad | null>(null);
  const receiverPadRef = useRef<SignaturePad | null>(null);

  const editorDataUrl = initialSignatures?.editorSignatureBase64 || '';
  const receiverDataUrl = initialSignatures?.receiverSignatureBase64 || '';

  useEffect(() => {
    if (!open) {
      setAktif('editor');
      setUyari('');
      setKaydediliyor(false);
      editorPadRef.current = null;
      receiverPadRef.current = null;
      return;
    }

    let iptalEdildi = false;
    const padlar: Array<{ key: Taraf; canvas: HTMLCanvasElement | null; dataUrl: string }> = [
      { key: 'editor', canvas: editorCanvasRef.current, dataUrl: editorDataUrl },
      { key: 'receiver', canvas: receiverCanvasRef.current, dataUrl: receiverDataUrl },
    ];

    const hazirla = async () => {
      for (const { key, canvas, dataUrl } of padlar) {
        if (!canvas || iptalEdildi) continue;
        // signature_pad v5 canvas koordinatlarını CSS pikseli olarak kullanır;
        // canvas boyutunu da CSS pikseli tutarız (DPR ölçeği fromDataURL'da 1).
        const genislik = canvas.getBoundingClientRect().width || canvas.clientWidth || 640;
        canvas.width = Math.round(genislik);
        canvas.height = CANVAS_YUKSEKLIGI_PX;

        const pad = new SignaturePad(canvas, {
          backgroundColor: 'rgba(0, 0, 0, 0)',
          penColor: '#0B1F3A',
          minWidth: 1.1,
          maxWidth: 2.6,
          dotSize: 1.4,
          velocityFilterWeight: 0.7,
          throttle: 16,
        });
        if (key === 'editor') editorPadRef.current = pad;
        else receiverPadRef.current = pad;

        pad.addEventListener('beginStroke', () => setUyari(''));
        pad.addEventListener('endStroke', () => {
          if (iptalEdildi) return;
          const dolu = !pad.isEmpty();
          setTamamlandi((onceki) => ({ ...onceki, [key]: dolu }));
        });

        if (dataUrl) {
          try {
            await pad.fromDataURL(dataUrl, { ratio: 1 });
          } catch (error) {
            console.warn('[SignatureCaptureSheet] Kayıtlı imza geri yüklenemedi:', error);
            pad.clear();
          }
        }
        if (!iptalEdildi) {
          const dolu = !pad.isEmpty();
          setTamamlandi((onceki) => ({ ...onceki, [key]: dolu }));
        }
      }
    };

    void hazirla();
    return () => {
      iptalEdildi = true;
      editorPadRef.current = null;
      receiverPadRef.current = null;
    };
  }, [open, editorDataUrl, receiverDataUrl]);

  const temizle = () => {
    const pad = aktif === 'editor' ? editorPadRef.current : receiverPadRef.current;
    if (!pad) return;
    pad.clear();
    setTamamlandi((onceki) => ({ ...onceki, [aktif]: false }));
    setUyari('');
  };

  const onayla = async () => {
    const editorPad = editorPadRef.current;
    const receiverPad = receiverPadRef.current;
    const editorDolu = Boolean(editorPad && !editorPad.isEmpty());
    const receiverDolu = Boolean(receiverPad && !receiverPad.isEmpty());
    setTamamlandi({ editor: editorDolu, receiver: receiverDolu });

    if (!editorPad || !receiverPad) {
      setUyari('İmza alanları hazır değil. Lütfen tekrar deneyin.');
      return;
    }
    if (!editorDolu && !receiverDolu) {
      setUyari('Düzenleyen ve teslim alan imzaları bekleniyor.');
      return;
    }
    if (!editorDolu) {
      setAktif('editor');
      setUyari('Düzenleyen imzası bekleniyor.');
      return;
    }
    if (!receiverDolu) {
      setAktif('receiver');
      setUyari('Teslim alan imzası bekleniyor.');
      return;
    }

    setUyari('');
    setKaydediliyor(true);
    try {
      await onConfirm({
        editorSignatureBase64: editorPad.toDataURL('image/png'),
        receiverSignatureBase64: receiverPad.toDataURL('image/png'),
        signedAt: new Date().toISOString(),
        signedByName: imzaSahibiAdi(editorName, receiverName),
      });
    } catch (error) {
      const mesaj = error instanceof Error ? error.message : 'İmzalar kaydedilemedi.';
      setUyari(mesaj);
    } finally {
      setKaydediliyor(false);
    }
  };

  const hazir = tamamlandi.editor && tamamlandi.receiver;
  const canvasKapsayici = (key: Taraf, label: string, ad: string) => (
    <div
      className={`relative h-[190px] w-full overflow-hidden rounded-xl border bg-white ${
        aktif === key ? 'border-[#2ED9A0]' : 'border-slate-300'
      } ${uyari && !tamamlandi[key] ? 'border-2 border-red-500 ring-2 ring-red-500/40' : ''}`}
    >
      <canvas
        ref={key === 'editor' ? editorCanvasRef : receiverCanvasRef}
        className="absolute inset-0 h-full w-full cursor-crosshair"
        style={{ touchAction: 'none', userSelect: 'none' }}
        aria-label={`${label} imza alanı`}
      />
      {!tamamlandi[key] && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-lg bg-[#0B1F3A]/70 px-3 py-1.5 text-[11px] font-bold text-white">
            {ad} için imzayı buraya çizin
          </span>
        </div>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Dijital İmza Onayı"
      subtitle="PDF oluşturmadan önce düzenleyen ve teslim alan imzaları zorunludur."
      zIndexClass="z-[160]"
      panelClassName="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={temizle} className={btnSecondary} disabled={kaydediliyor}>
            <Eraser className="h-4 w-4" /> Temizle
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onClose} className={btnSecondary} disabled={kaydediliyor}>
              Vazgeç
            </button>
            <button
              type="button"
              onClick={() => void onayla()}
              aria-disabled={!hazir || kaydediliyor}
              className={`${btnPrimary} ${!hazir || kaydediliyor ? 'opacity-60' : ''}`}
            >
              <ShieldCheck className="h-4 w-4" />
              {kaydediliyor ? 'Kaydediliyor...' : 'Onayla ve PDF Oluştur'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-2" role="tablist" aria-label="İmza sahipleri">
          {([
            { key: 'editor' as Taraf, baslik: 'Düzenleyen', ad: editorName },
            { key: 'receiver' as Taraf, baslik: 'Teslim Alan / Müşteri', ad: receiverName },
          ]).map(({ key, baslik, ad }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={aktif === key}
              onClick={() => {
                setAktif(key);
                setUyari('');
              }}
              className={`flex-1 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                aktif === key
                  ? 'border-[#2ED9A0] bg-[#2ED9A0]/10'
                  : 'border-[#2D9CDB]/30 bg-[#0e1b33]'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white">{baslik}</span>
                {tamamlandi[key] ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2ED9A0]" />
                ) : (
                  <PenLine className="h-4 w-4 shrink-0 text-gray-500" />
                )}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-gray-400" title={ad}>
                {ad || '—'}
              </span>
            </button>
          ))}
        </div>

        {uyari && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-500/60 bg-red-950/50 px-3 py-2 text-[12px] font-bold text-red-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" /> {uyari}
          </div>
        )}

        <div className="relative h-[190px] w-full">
          {/* İki canvas da mounted kalır; pasif olan gizlenir ama boyutunu korur. */}
          <div className={`absolute inset-0 ${aktif === 'editor' ? '' : 'invisible pointer-events-none'}`}>
            {canvasKapsayici('editor', 'Düzenleyen', editorName || 'Düzenleyen')}
          </div>
          <div className={`absolute inset-0 ${aktif === 'receiver' ? '' : 'invisible pointer-events-none'}`}>
            {canvasKapsayici('receiver', 'Teslim Alan', receiverName || 'Teslim Alan')}
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-gray-400">
          Fare, dokunmatik ekran veya kalem (stylus) kullanabilirsiniz. “Temizle” yalnızca açık sekmedeki
          imzayı siler; diğer tarafın imzası korunur.
        </p>
      </div>
    </Modal>
  );
};
