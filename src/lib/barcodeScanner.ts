// Telefon kamerasıyla barkod okuma.
// @zxing/browser npm paketi kullanılır; CDN / harici script yoktur.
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

export const zxingBarcodeScanner: BarcodeScanner = {
  async start(video, onDetected) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Bu tarayıcı kamerayı desteklemiyor veya güvenli bir bağlam gerekiyor.');
    }

    // Arka kamera tercih edilir; cihazda yoksa ön kameraya düşülür.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 1280 },
      },
    });

    // Kare QR kodlar küçük ve net olmalı; destekleyen cihazlarda sürekli odak istenir.
    // Bazı tarayıcılar focusMode'u desteklemez; bu durumda kısıt sessizce yok sayılır.
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack?.applyConstraints) {
      const focusConstraint = { focusMode: 'continuous' } as unknown as MediaTrackConstraintSet;
      void videoTrack.applyConstraints({ advanced: [focusConstraint] }).catch(() => {
        // Odak kısıtı desteklenmiyorsa varsayılan kamera odağı kullanılır.
      });
    }

    let controls: IScannerControls | null = null;
    let stopped = false;

    const stop = () => {
      if (stopped) return;
      stopped = true;
      try {
        controls?.stop();
      } catch {
        // Tarama zaten durmuş olabilir; kapatmayı engelleme.
      }
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };

    try {
      video.muted = true;
      video.setAttribute('playsinline', 'true');

      // Kütüphane yalnızca kamera açıldığında yüklenir; ilk açılış paketini büyütmez.
      // Etiketlerdeki CODE128 barkodların yanı sıra kare QR kodlar da okunur.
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
      // Küçük / düşük kontrastlı QR kodları daha ısrarlı dene.
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new BrowserMultiFormatReader(hints);

      // ZXing her karede "bulunamadı" döndürebilir; aynı hatayı tekrar tekrar basmayız.
      let failureLogged = false;
      const logFailure = (message: string, detail?: unknown) => {
        if (failureLogged) return;
        failureLogged = true;
        console.error(`[barcodeScanner] ${message}`, detail);
      };

      controls = await reader.decodeFromStream(stream, video, (result, error) => {
        if (error) {
          logFailure('Barkod okuma başarısız.', error);
          return;
        }
        const value = result?.getText()?.trim();
        if (!value) {
          logFailure('Barkod okuma başarısız: okunan değer boş.');
          return;
        }
        stop();
        onDetected(value);
      });

      // Okuma callback'i stop()'u, decodeFromStream henüz dönmeden çağırabilir.
      if (stopped) stop();
    } catch (error) {
      stop();
      throw error;
    }

    return stop;
  },
};
