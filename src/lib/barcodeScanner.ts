// Telefon kamerasıyla QR / barkod okuma.
// Önce tarayıcıdaki yerleşik BarcodeDetector denenir; yoksa veya okuyamazsa
// jsQR (QR) + ZXing (1D barkodlar) fallback'i devreye girer. CDN/Yerel script yoktur.
// Kamera yalnızca çağıran (Kamera ile okut butonu) tarafından başlatılır.

import type { IScannerControls } from '@zxing/browser';
import type { DecodeHintType as DecodeHintTypeKey } from '@zxing/library';

export interface BarcodeScanner {
  /**
   * Kamerayı açar ve barkod okunana kadar tarar.
   * Dönen fonksiyon çağrıldığında tarama ve kamera tamamen kapatılır.
   */
  start(video: HTMLVideoElement, onDetected: (value: string) => void): Promise<() => void>;
}

/** İzin reddi / güvenli bağlam hatası mı? (kullanıcıya özel mesaj için) */
export function isPermissionDenied(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name || '';
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name)) return true;
  const message = String((error as { message?: string } | null)?.message || '').toLowerCase();
  return message.includes('permission denied') || message.includes('permission dismissed');
}

const DESTEKLI_FORMATLAR = [
  'qr_code',
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
];

interface YerlesikTespit {
  rawValue: string;
}

interface YerlesikOkuyucu {
  detect(source: CanvasImageSource): Promise<YerlesikTespit[]>;
}

type YerlesikOkuyucuCtor = new (options?: { formats?: string[] }) => YerlesikOkuyucu;

function yerlesikOkuyucuCtor(): YerlesikOkuyucuCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: YerlesikOkuyucuCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

export const zxingBarcodeScanner: BarcodeScanner = {
  async start(video, onDetected) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Bu tarayıcı kamerayı desteklemiyor veya güvenli bir bağlam gerekiyor.');
    }

    // Arka kamera tercih edilir; yüksek çözünürlük ve sürekli odak istenir.
    // Desteklenmeyen kısıtlar tarayıcı tarafından sessizce yok sayılır.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1920 },
        frameRate: { ideal: 30 },
      },
    });

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack?.applyConstraints) {
      const focusConstraint = { focusMode: 'continuous' } as unknown as MediaTrackConstraintSet;
      void videoTrack.applyConstraints({ advanced: [focusConstraint] }).catch(() => {
        // Odak kısıtı desteklenmiyorsa varsayılan kamera odağı kullanılır.
      });
    }

    let controls: IScannerControls | null = null;
    let rafId: number | null = null;
    let stopped = false;
    let bulundu = false;

    const stopRaf = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const stop = () => {
      if (stopped) return;
      stopped = true;
      stopRaf();
      try {
        controls?.stop();
      } catch {
        // Tarama zaten durmuş olabilir; kapatmayı engelleme.
      }
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };

    // Algılama her kaynakta bir kez bildirilir; kamera akışı önce kapatılır.
    const raporla = (value: string) => {
      if (bulundu || stopped) return;
      const temiz = value.trim();
      if (!temiz) return;
      bulundu = true;
      stop();
      onDetected(temiz);
    };

    try {
      video.muted = true;
      video.setAttribute('playsinline', 'true');
      video.srcObject = stream;
      await video.play().catch(() => {
        // Otomatik oynatma engellense de ZXing/jakQR kareleri okumayı dener.
      });

      // Yerleşik BarcodeDetector varsa önce onu dene; başarısız olursa fallback
      // okuyucular aynı kareleri taramaya devam eder.
      const Ctor = yerlesikOkuyucuCtor();
      let yerlesik: YerlesikOkuyucu | null = null;
      if (Ctor) {
        try {
          yerlesik = new Ctor({ formats: DESTEKLI_FORMATLAR });
        } catch {
          yerlesik = null;
        }
      }

      // jsQR her zaman yüklenir; tarayıcıda BarcodeDetector olsa bile QR için
      // ikinci bir okuyucu olarak çalışır.
      const jsQRModul = await import('jsqr');
      const jsQrFn = jsQRModul.default;

      const [{ BrowserMultiFormatReader, BarcodeFormat }, { DecodeHintType }] =
        await Promise.all([import('@zxing/browser'), import('@zxing/library')]);

      const hints = new Map<DecodeHintTypeKey, unknown>();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.QR_CODE,
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
      ]);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new BrowserMultiFormatReader(hints);

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Kamera görüntüsü okunamadı (canvas desteklenmiyor).');

      // ZXing, kamera karesindeki 1D barkodları da okur. Callback'in gelmesi
      // için decodeFromStream çağrısı beklenmez; stop() her iki yoldan güvenlidir.
      controls = await reader.decodeFromStream(stream, video, (result) => {
        const value = result?.getText();
        if (value) raporla(value);
      });
      // Callback start() dönmeden çalışıp stop()'u tetiklediyse controls henüz
      // atanmamıştı; tarama döngüsünü burada kesin kapat.
      if (stopped) {
        try {
          controls?.stop();
        } catch {
          // Zaten kapanmış olabilir.
        }
      }

      let sonTarama = 0;
      let yerlesikHataVerdi = false;
      const tara = async () => {
        if (stopped) return;
        rafId = window.requestAnimationFrame(() => void tara());

        const simdi = performance.now();
        // Saniyede ~20 kare; gereksiz CPU kullanımını azaltır.
        if (simdi - sonTarama < 50) return;
        sonTarama = simdi;

        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!w || !h || video.readyState < 2) return;

        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        ctx.drawImage(video, 0, 0, w, h);

        // 1) Yerleşik BarcodeDetector (varsa).
        if (yerlesik && !yerlesikHataVerdi) {
          try {
            const sonuclar = await yerlesik.detect(canvas);
            const deger = sonuclar.find((s) => s.rawValue?.trim())?.rawValue;
            if (deger) {
              raporla(deger);
              return;
            }
          } catch {
            yerlesikHataVerdi = true;
          }
        }

        if (stopped) return;

        // 2) jsQR fallback - QR kodlar için en dayanıklı yol.
        try {
          const piksel = ctx.getImageData(0, 0, w, h);
          const qr = jsQrFn(piksel.data, w, h, { inversionAttempts: 'attemptBoth' });
          if (qr?.data?.trim()) {
            raporla(qr.data);
            return;
          }
        } catch {
          // Kare okunamadıysa sonraki karede tekrar dene.
        }

        if (stopped) return;

        // 3) ZXing fallback - canvas üzerinden tüm desteklenen formatlar.
        try {
          const result = reader.decodeFromCanvas(canvas);
          const value = result?.getText();
          if (value) raporla(value);
        } catch {
          // Bulunamadı hatası her karede normal; sessizce devam et.
        }
      };
      rafId = window.requestAnimationFrame(() => void tara());
    } catch (error) {
      stop();
      throw error;
    }

    return stop;
  },
};
