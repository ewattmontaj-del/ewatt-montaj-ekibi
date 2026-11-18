// Masaüstü (Electron) köprüsü için tip tanımları.
// Tarayıcıda çalışırken window.ewattDesktop tanımsızdır; tüm çağrılar
// opsiyonel zincirleme ile yapılmalıdır.

export type DesktopUpdateState = 'checking' | 'idle' | 'downloading' | 'downloaded' | 'error';

export interface DesktopUpdateStatus {
  state: DesktopUpdateState;
  version?: string;
  percent?: number;
  /** Güncelleme indirildi ancak aktif işlem nedeniyle yeniden başlatma ertelendi. */
  deferred?: boolean;
}

export interface EwattDesktopApi {
  isDesktop: true;
  platform: string;
  versions: {
    electron: string;
    chrome: string;
    node: string;
  };
  getAppVersion(): Promise<string>;
  /** Aktif stok/satış/fiş işlemi olduğunu ana sürece bildirir. */
  setBusy(busy: boolean): void;
  /** Güncellemeyi kurup uygulamayı yeniden başlatır. */
  restartNow(): void;
  /** Manuel güncelleme kontrolü ister. */
  checkForUpdates(): void;
  /** Ana süreçten gelen güncelleme durumlarını dinler. */
  onUpdateStatus(callback: (status: DesktopUpdateStatus) => void): () => void;
}

declare global {
  interface Window {
    ewattDesktop?: EwattDesktopApi;
  }
}

export function getDesktopApi(): EwattDesktopApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.ewattDesktop;
}

export function isDesktopApp(): boolean {
  return Boolean(getDesktopApi()?.isDesktop);
}
