// Telefon kamerasıyla barkod okuma.
// @zxing/browser npm paketi kullanılır; CDN / harici script yoktur.
// Kamera yalnızca çağıran (Kamera ile okut butonu) tarafından başlatılır.

import type { IScannerControls } from '@zxing/browser';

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
        height: { ideal: 720 },
      },
    });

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
      // Cihaz etiketleri Code 128 (1D) olduğu için yalnızca 1D okuyucu kullanılır.
      const { BrowserMultiFormatOneDReader } = await import('@zxing/browser');
      const reader = new BrowserMultiFormatOneDReader();
      controls = await reader.decodeFromStream(stream, video, (result) => {
        const value = result?.getText()?.trim();
        if (!value) return;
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
