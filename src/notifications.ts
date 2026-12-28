/**
 * ============================================================================
 * EWatt – OneSignal Web Push (TEK DOSYA İSTEMCİ MODÜLÜ)
 * ============================================================================
 *
 * Bu dosya OneSignal ile ilgili HER ŞEYİ içerir:
 *   • SDK'yı kendisi yükler ve başlatır (index.html'de ayrı kod YOK)
 *   • Açılışta otomatik bildirim izni ister (tarayıcı kuralı gereği ilk
 *     dokunuşta bir kez daha dener)
 *   • Giriş yapan kullanıcıyı cihaza bağlar (OneSignal.login)
 *   • Dizgi Atölyesi hesabına cihazda `role = 'dizgi'` etiketi koyar; sunucu
 *     bu etiketle dizgi dışı push'ları engeller, dizgi push'larını yönlendirir
 *   • Bildirim geldiğinde (uygulama açıkken) zil sesini çalar
 *   • Sunucudaki /api/notify üzerinden tüm abonelere push gönderir
 *   • Başarısız olursa GERÇEK hata mesajını döndürür (sahte başarı yok)
 *
 * GÜVENLİK: OneSignal REST API anahtarı burada DEĞİLDİR. Sadece sunucuda
 * (Netlify Function / server.ts) process.env.ONESIGNAL_REST_API_KEY olarak
 * durur. İstemciye asla gönderilmez.
 * ============================================================================
 */
import { isDizgiRole, notificationUnit } from './lib/roles';
import { Capacitor } from '@capacitor/core';
import * as OneSignalModule from 'onesignal-cordova-plugin';

export interface PushResult {
  ok: boolean;
  /** Başarısızlıkta kullanıcıya gösterilecek gerçek hata mesajı. */
  error?: string;
  /** OneSignal'ın bildirdiği alıcı cihaz sayısı. */
  recipients?: number;
}

/** OneSignal v16 `User.PushSubscription` — cihaz aboneliği durumu. */
interface SdkPushSubscription {
  /** Cihazın OneSignal Subscription ID'si; SDK hazır olana kadar null olabilir. */
  id?: string | null;
  /** FCM/APNs push token'ı; abonelik tamamlanana kadar null olabilir. */
  token?: string | null;
  /** true ise cihaz OneSignal tarafında "subscribed" durumundadır. */
  optedIn?: boolean;
  optIn: () => Promise<void>;
  optOut?: () => Promise<void>;
}

type OneSignalSdk = {
  init: (options: Record<string, unknown>) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  logout: () => Promise<void>;
  Notifications: {
    /** Web v16: boolean | Native v5: hasPermission() ile güncellenen özellik. */
    permission: boolean;
    isPushSupported?: () => boolean;
    requestPermission: () => Promise<boolean>;
    addEventListener: (event: string, listener: (event: unknown) => void) => void;
  };
  Slidedown?: {
    promptPush: () => Promise<void>;
  };
  User?: {
    addTags: (tags: Record<string, string>) => Promise<void>;
    PushSubscription?: SdkPushSubscription;
  };
};

/** Giriş yapan kullanıcının bildirim hedeflemesi için etiketleri. */
export interface PushUserTags {
  role?: string;
  email?: string;
  fullName?: string;
  isFounder?: boolean;
  /** profiles.approval_status; sunucu `approved = true` filtresi kullanır. */
  approvalStatus?: string;
}

declare global {
  interface Window {
    OneSignalDeferred?: Array<(oneSignal: OneSignalSdk) => void | Promise<void>>;
    __ewattOneSignal?: Promise<OneSignalSdk | null>;
  }
}

const SDK_URL = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';

/** Vite, .env içindeki VITE_ONESIGNAL_APP_ID değerini buraya gömer. */
const APP_ID = String(import.meta.env.VITE_ONESIGNAL_APP_ID || '').trim();

const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';

function resolveNotifyEndpoint(): string {
  const configured = String(import.meta.env.VITE_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  const base = configured || CANLI_SITE_URL;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return '/api/notify';
    try {
      if (configured && new URL(base).host === window.location.host) return '/api/notify';
    } catch {
      // Geçersiz URL: aşağıdaki mutlak adrese düş.
    }
  }
  return `${base}/api/notify`;
}

/** OneSignal App ID tanımlı mı? (App ID herkese açıktır, gizli değildir.) */
export function isPushConfigured(): boolean {
  return (
    APP_ID.length > 0 &&
    !APP_ID.includes('%') &&
    !APP_ID.toUpperCase().startsWith('BURAYA')
  );
}

/* --------------------------------------------------------------------------
 * ZİL SESİ
 * Dosya gerektirmez (WebAudio ile üretilir). Bildirimi ALAN cihazda çalar.
 * Android WebView'de AudioContext ilk kullanıcı dokunuşuna kadar askıda
 * kalır; ilk dokunuşta açılır ve sonraki realtime bildirimlerinde ses çıkar.
 * ------------------------------------------------------------------------ */
let lastSoundAt = 0;
let audioCtx: AudioContext | null = null;
let audioUnlockInstalled = false;

function ensureAudioContext(): AudioContext | null {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

/** İlk dokunuşta WebAudio'yu açar (Android APK / iOS WebView için gerekli). */
export function setupNotificationAudioUnlock(): void {
  if (audioUnlockInstalled || typeof window === 'undefined') return;
  audioUnlockInstalled = true;
  const unlock = () => {
    const ctx = ensureAudioContext();
    if (ctx && ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
}

setupNotificationAudioUnlock();

export function playNotificationSound(): void {
  // Aynı olay hem Supabase Realtime hem OneSignal foreground olayıyla
  // gelebilir; kısa bir pencerede tekrar çalmayı engeller.
  const now = Date.now();
  if (now - lastSoundAt < 1500) return;
  lastSoundAt = now;
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // 1. yüksek ping (E5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, t);
    gain1.gain.setValueAtTime(0.2, t);
    gain1.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(t);
    osc1.stop(t + 0.35);

    // 2. çan sesi (B5)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(987.77, t + 0.12);
    gain2.gain.setValueAtTime(0.25, t + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(t + 0.12);
    osc2.stop(t + 0.7);
  } catch {
    // Ses çalınamazsa uygulama çalışmaya devam eder.
  }
}

/* --------------------------------------------------------------------------
 * SDK YÜKLEME + BAŞLATMA (index.html'de ayrı script gerekmez)
 * ------------------------------------------------------------------------ */
/** Init sonrası sessiz opt-in'in yalnızca bir kez planlanmasını sağlar. */
let autoOptInScheduled = false;
/** Native OneSignal.initialize yalnızca bir kez çağrılır; tamamlanma promise'i. */
let nativeInitPromise: Promise<boolean> | null = null;
/** Son native başlatma/izin hatası (kullanıcıya göstermek için). */
let nativeLastError: string | null = null;

/** Capacitor Android/iOS APK mı? (Web Push API yerine OneSignal Cordova v5 kullanılır.) */
export function isNativePushPlatform(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

interface CordovaWindow {
  cordova?: {
    exec: (
      success: (value: unknown) => void,
      failure: (error: unknown) => void,
      service: string,
      action: string,
      args: unknown[]
    ) => void;
  };
}

/** cordova.js / native eklenti köprüsünün yüklenmesini bekler. */
function waitForCordovaBridge(timeoutMs = 10000): Promise<boolean> {
  return new Promise((resolve) => {
    const hasBridge = () =>
      typeof (window as unknown as CordovaWindow).cordova?.exec === 'function';
    if (hasBridge()) {
      resolve(true);
      return;
    }
    const startedAt = Date.now();
    const finish = (ok: boolean) => {
      window.clearInterval(interval);
      window.removeEventListener('deviceready', onReady);
      resolve(ok);
    };
    const onReady = () => finish(hasBridge());
    const interval = window.setInterval(() => {
      if (hasBridge()) finish(true);
      else if (Date.now() - startedAt >= timeoutMs) finish(false);
    }, 100);
    window.addEventListener('deviceready', onReady);
  });
}

/**
 * Gerçek native OneSignal (Cordova v5) nesnesini çözer.
 *
 * Vite, CommonJS 'onesignal-cordova-plugin' modülünü ES-modül olarak
 * sarmalayarak `import OneSignal from '...'` sonucunda `uo.default.initialize`
 * şeklinde "is not a function" hatası verebilen bir default-sarmalama üretebilir.
 *
 * Çözüm sırası:
 *   1) Cordova WebView'de native eklenti zaten `window.plugins.OneSignal` olarak
 *      yayımlanır (öncelik).
 *   2) Aksi halde Vite ES-modül sarmalaması: `OneSignalModule.default`
 *      (varsa ve `initialize` fonksiyonu içeriyorsa), aksi halde
 *      `OneSignalModule` doğrudan kullanılır.
 *   3) Sonuç `typeof sdk?.initialize === 'function'` ile doğrulanır.
 */
function resolveOneSignalNative(): any {
  // 1) Cordova köprüsüsü: native eklenti window.plugins altında bulunur.
  const plugin = (window as any)?.plugins?.OneSignal;
  if (plugin && typeof plugin.initialize === 'function') {
    return plugin;
  }

  // 2) Vite ES-modül default sarmalama çözümü.
  const sdk =
    (OneSignalModule as any)?.default?.initialize
      ? (OneSignalModule as any).default
      : OneSignalModule;
  if (sdk && typeof sdk.initialize === 'function') {
    return sdk;
  }

  return null;
}

/** Native OneSignal nesnesi (modül yüklendiğinde bir kez çözümlenir). */
let OneSignal: any = resolveOneSignalNative();

/**
 * OneSignal Cordova v5 (Capacitor Android) başlatma.
 * v5 API: OneSignal.initialize(appId) → void,
 *         OneSignal.Notifications.requestPermission(fallbackToSettings) → Promise<boolean>,
 *         OneSignal.Notifications.getPermissionAsync() → Promise<boolean>,
 *         OneSignal.login(externalId) → void.
 *
 * `initialize()` void döndüğü için, native `init` işleminin gerçekten bittiği
 * aynı Cordova komut kuyruğuna eklenen bir exec ile doğrulanır. Aksi halde
 * `requestPermission(true)` erken çağrılır ve izin penceresi açılmaz.
 */
export function initNativeOneSignal(): boolean {
  if (!isNativePushPlatform() || !isPushConfigured()) return false;
  if (typeof (window as unknown as CordovaWindow).cordova?.exec !== 'function') {
    nativeLastError =
      'Cordova native köprüsü (cordova.js) yüklenmedi. APK uzak URL yerine yerel dist/ ile derlenmeli.';
    console.error('[OneSignal Native]', nativeLastError);
    return false;
  }
  if (nativeInitPromise) return true;

  nativeInitPromise = (async () => {
    try {
      OneSignal.initialize(APP_ID);

      // Cordova komutları sırayla işlenir; bu çağrı ancak native `init`
      // (OneSignal.initWithContext) tamamlandıktan sonra sonuç döndürür.
      await new Promise<void>((resolve, reject) => {
        (window as unknown as CordovaWindow).cordova!.exec(
          () => resolve(),
          (err: unknown) => reject(err),
          'OneSignalPush',
          'getPermissionInternal',
          []
        );
      });

      // Uygulama AÇIKKEN bildirim gelirse uygulama içi zil sesi çalar.
      // preventDefault() ÇAĞRILMAZ: OneSignal/Android kanalı kendi sesi ve
      // titreşimiyle sistem bildirimini göstermeye devam eder.
      OneSignal.Notifications.addEventListener('foregroundWillDisplay', () => {
        playNotificationSound();
      });

      // İzin değiştiğinde ProfileModal / Panel arayüzünü güncelle.
      OneSignal.Notifications.addEventListener('permissionChange', () => {
        window.dispatchEvent(new Event('ewatt:push-permission'));
      });

      nativeLastError = null;
      return true;
    } catch (err) {
      nativeLastError = `OneSignal başlatılamadı: ${err instanceof Error ? err.message : String(err)}`;
      console.error('[OneSignal Native]', nativeLastError, err);
      nativeInitPromise = null; // Sonraki deneme için sıfırla
      return false;
    }
  })();

  return true;
}

/** OneSignal.initialize dahil native SDK'nın tamamen hazır olduğunu garanti eder. */
export async function ensureNativeOneSignalReady(): Promise<{ ok: boolean; error?: string }> {
  if (!isNativePushPlatform()) {
    return { ok: false, error: 'Bu ortam native Android/iOS uygulaması değil.' };
  }
  if (!isPushConfigured()) {
    return { ok: false, error: 'OneSignal App ID yapılandırılmamış (VITE_ONESIGNAL_APP_ID eksik).' };
  }
  if (!(await waitForCordovaBridge())) {
    nativeLastError =
      'Cordova native köprüsü (cordova.js) yüklenemedi; APK uzak URL yerine yerel dist/ ile açılmalı.';
    console.error('[OneSignal Native]', nativeLastError);
    return { ok: false, error: nativeLastError };
  }
  if (!initNativeOneSignal()) {
    return { ok: false, error: nativeLastError || 'OneSignal başlatılamadı.' };
  }
  const ok = await nativeInitPromise;
  return ok
    ? { ok: true }
    : { ok: false, error: nativeLastError || 'OneSignal native başlatma tamamlanamadı.' };
}

export interface NativePushResult {
  ok: boolean;
  /** Başarısızlıkta ekranda gösterilecek gerçek hata / ayar yönlendirmesi. */
  error?: string;
  /** Kullanıcı daha önce reddettiyse ayarlardan açılması gerekir. */
  needsSettings?: boolean;
}

export const ANDROID_PUSH_SETTINGS_HINT =
  'Telefon Ayarları → Uygulamalar → EWATT → Bildirimler kısmından izin verin.';

/**
 * Android APK'da "Telefon Bildirimlerini Aç" tek tık akışı:
 * initialize tamamlanmasını bekle → await requestPermission(true) →
 * izin hâlâ false ise gerçek nedeni / ayar yönlendirmesini döndür (yutma).
 */
export async function enableNativePush(userId: string): Promise<NativePushResult> {
  const ready = await ensureNativeOneSignalReady();
  if (!ready.ok) {
    return { ok: false, needsSettings: true, error: ready.error };
  }

  try {
    const accepted = await OneSignal.Notifications.requestPermission(true);
    let granted = accepted;
    if (!granted) {
      // Bazı Android sürümlerinde izin penceresi kapanmadan false dönebilir.
      granted = await OneSignal.Notifications.getPermissionAsync();
    }
    if (!granted) {
      let canAsk = false;
      try {
        canAsk = await OneSignal.Notifications.canRequestPermission();
      } catch {
        canAsk = false;
      }
      const error = canAsk
        ? `Bildirim izni verilmedi. Lütfen tekrar deneyin veya ${ANDROID_PUSH_SETTINGS_HINT}`
        : `Bildirim izni reddedilmiş veya kapalı. ${ANDROID_PUSH_SETTINGS_HINT}`;
      console.warn('[OneSignal Native]', error);
      window.dispatchEvent(new Event('ewatt:push-permission'));
      return { ok: false, needsSettings: !canAsk, error };
    }

    OneSignal.login(userId);
    // App.tsx'teki ewatt:push-permission dinleyicisi etiketleri yeniden yazar.
    window.dispatchEvent(new Event('ewatt:push-permission'));
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const error = `Bildirim izni istenirken hata oluştu: ${message}. ${ANDROID_PUSH_SETTINGS_HINT}`;
    console.error('[OneSignal Native] İzin/login hatası:', err);
    return { ok: false, needsSettings: true, error };
  }
}

function loadSdk(): Promise<OneSignalSdk | null> {
  if (typeof window === 'undefined' || !isPushConfigured()) {
    return Promise.resolve(null);
  }
  if (window.__ewattOneSignal) return window.__ewattOneSignal;

  window.__ewattOneSignal = new Promise<OneSignalSdk | null>((resolve) => {
    if (isNativePushPlatform()) {
      void ensureNativeOneSignalReady().then((ready) => {
        if (!ready.ok) {
          console.error('[OneSignal Native]', ready.error);
          window.__ewattOneSignal = undefined; // Sonraki çağrıda tekrar denenebilsin
          resolve(null);
          return;
        }

        const nativeSdkAdapter: OneSignalSdk = {
          init: async () => {},
          login: async (externalId: string) => {
            OneSignal.login(externalId);
          },
          logout: async () => {
            OneSignal.logout();
          },
          Notifications: {
            get permission() {
              return OneSignal.Notifications.hasPermission();
            },
            isPushSupported: () => true,
            requestPermission: async () => OneSignal.Notifications.requestPermission(true),
            addEventListener: (event: string, listener: (event: unknown) => void) => {
              OneSignal.Notifications.addEventListener(event as any, listener as any);
            },
          },
          User: {
            addTags: async (tags: Record<string, string>) => {
              OneSignal.User.addTags(tags);
            },
            PushSubscription: {
              get id() {
                return OneSignal.User.pushSubscription.id ?? null;
              },
              get token() {
                return OneSignal.User.pushSubscription.token ?? null;
              },
              get optedIn() {
                return OneSignal.User.pushSubscription.optedIn;
              },
              optIn: async () => {
                OneSignal.User.pushSubscription.optIn();
              },
              optOut: async () => {
                OneSignal.User.pushSubscription.optOut();
              },
            },
          },
        };

        resolve(nativeSdkAdapter);
      });
      return;
    }

    window.OneSignalDeferred = window.OneSignalDeferred || [];

    window.OneSignalDeferred.push(async (oneSignal) => {
      try {
        await oneSignal.init({
          appId: APP_ID,
          allowLocalhostAsSecureOrigin: true,
          notifyButton: { enable: false },
          welcomeNotification: { disable: true },
          autoResubscribe: true,
        });

        // Uygulama AÇIKKEN bildirim gelirse zil sesi çal (alan cihazda).
        // OneSignal v16'da varsayılan davranış bildirimi GÖSTERMEKTİR.
        // preventDefault() çağırmıyoruz; çağırsaydık sistem bildirimi kaybolurdu.
        try {
          oneSignal.Notifications.addEventListener('foregroundWillDisplay', (event) => {
            playNotificationSound();
            // Bazı SDK sürümleri olayı iptal etmiş olarak iletebilir; böyle bir
            // durumda bildirimi elle göstererek yine de görünür kılarız.
            const e = event as {
              defaultPrevented?: boolean;
              notification?: { display?: () => Promise<void> | void };
            };
            if (e?.defaultPrevented && e?.notification?.display) {
              void Promise.resolve(e.notification.display()).catch(() => undefined);
            }
          });
        } catch (err) {
          console.warn('[OneSignal] foreground dinleyicisi eklenemedi:', err);
        }

        // Kullanıcı izin verdiğinde/reddettiğinde arayüzü güncelle.
        try {
          oneSignal.Notifications.addEventListener('permissionChange', () => {
            window.dispatchEvent(new Event('ewatt:push-permission'));
          });
        } catch (err) {
          console.warn('[OneSignal] permissionChange dinleyicisi eklenemedi:', err);
        }

        // Init tamamlandıktan 3 saniye sonra YALNIZCA BİR KEZ: izin zaten
        // verilmişse cihazı sessizce abone et. Döngü/yoklama/olay dinleyicisi
        // yoktur; bu yüzden ana iş parçacığını kilitlemez.
        if (!autoOptInScheduled) {
          autoOptInScheduled = true;
          window.setTimeout(() => {
            if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
              return;
            }
            void Promise.resolve(oneSignal.User?.PushSubscription?.optIn?.()).catch(
              (err: unknown) => {
                console.warn('[OneSignal] Sessiz opt-in hatası:', err);
              }
            );
          }, 3000);
        }

        resolve(oneSignal);
      } catch (err) {
        console.warn('[OneSignal] Başlatma hatası:', err);
        resolve(null);
      }
    });

    // SDK'yı sayfaya ekle (bir kez).
    if (!document.querySelector('script[data-onesignal-sdk]')) {
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.defer = true;
      script.setAttribute('data-onesignal-sdk', 'true');
      document.head.appendChild(script);
    }
  });

  return window.__ewattOneSignal;
}

/* --------------------------------------------------------------------------
 * PLATFORM TESPİTİ (iOS / mobil / kurulu PWA)
 * ------------------------------------------------------------------------ */
/** iPhone / iPad / iPod mu? (iPadOS 13+ kendini Mac olarak tanıtır.) */
export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const classicIOS = /iPad|iPhone|iPod/i.test(ua);
  const iPadOS = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  return classicIOS || iPadOS;
}

/** Uygulama ana ekrana eklenmiş (standalone) olarak mı açılmış? */
export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  const displayMode = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const iosStandalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(displayMode || iosStandalone);
}

/** Mobil cihaz mı? (Otomatik izin istemeyi kısıtlamak için kullanılır.) */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua) || isIOS();
}

/** iPhone/iPad'de Safari sekmesinde web push çalışmaz; Ana Ekrana Ekle gerekir. */
export const IOS_INSTALL_HINT =
  'iPhone/iPad: Bildirimler için Safari → Paylaş → "Ana Ekrana Ekle" yapın, sonra uygulamayı ana ekrandan açın (iOS 16.4+).';

/* --------------------------------------------------------------------------
 * İZİN
 * ------------------------------------------------------------------------ */
export type PushPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported'
  | 'unconfigured';

/** Mevcut bildirim izin durumu (arayüzde göstermek için, senkron). */
export function getPushPermissionState(): PushPermissionState {
  if (!isPushConfigured()) return 'unconfigured';
  if (isNativePushPlatform()) {
    // Native tarafta Web Notification API'si değil OneSignal v5 izni esastır.
    // Cordova köprüsü hazırsa hasPermission(), değilse getPushPermissionStateAsync().
    if ('cordova' in window && OneSignal.Notifications?.hasPermission) {
      return OneSignal.Notifications.hasPermission() ? 'granted' : 'default';
    }
    return 'default';
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission as 'granted' | 'denied' | 'default';
}

/**
 * Platform-farkındaki gerçek izin durumu.
 * Android APK'da OneSignal.Notifications.getPermissionAsync() (v5) kullanılır;
 * böylece modal açıldığında "desteklemiyor" hatası yerine gerçek izin görünür.
 */
export async function getPushPermissionStateAsync(): Promise<PushPermissionState> {
  if (!isPushConfigured()) return 'unconfigured';
  if (isNativePushPlatform()) {
    const ready = await ensureNativeOneSignalReady();
    if (!ready.ok) return 'default';
    try {
      const granted = await OneSignal.Notifications.getPermissionAsync();
      if (granted) return 'granted';
      const canAsk = await OneSignal.Notifications.canRequestPermission();
      return canAsk ? 'default' : 'denied';
    } catch (err) {
      console.error('[OneSignal Native] İzin durumu okunamadı:', err);
      return 'default';
    }
  }
  return getPushPermissionState();
}

/**
 * İzin durumu değişince arayüzü haberdar eder.
 * Dönüş: dinleyiciyi kaldıran fonksiyon.
 */
export function onPushPermissionChange(
  callback: (state: PushPermissionState) => void
): () => void {
  const handler = () => {
    void getPushPermissionStateAsync().then(callback);
  };
  window.addEventListener('ewatt:push-permission', handler);
  return () => window.removeEventListener('ewatt:push-permission', handler);
}

/**
 * Bildirim izni ister.
 * Dönüş: true = izinli, false = verilmedi/desteklenmiyor,
 *        null = OneSignal yapılandırılmamış (App ID eksik).
 */
export async function requestPushPermission(): Promise<boolean | null> {
  const oneSignal = await loadSdk();
  if (!oneSignal) return null;

  try {
    if (isNativePushPlatform()) {
      const ready = await ensureNativeOneSignalReady();
      if (!ready.ok) {
        console.error('[OneSignal Native]', ready.error);
        return false;
      }
      // v5'te requestPermission(true) Promise<boolean> döner (callback yok).
      const accepted = await OneSignal.Notifications.requestPermission(true);
      window.dispatchEvent(new Event('ewatt:push-permission'));
      return accepted || (await OneSignal.Notifications.getPermissionAsync());
    }
    if (oneSignal.Notifications.isPushSupported && !oneSignal.Notifications.isPushSupported()) {
      return false;
    }
    if (oneSignal.Notifications.permission) return true;

    await oneSignal.Notifications.requestPermission();
    return Boolean(oneSignal.Notifications.permission);
  } catch (err) {
    console.warn('[OneSignal] İzin isteği hatası:', err);
    return false;
  }
}

/** "Test Bildirimi Gönder" için tek seferlik abonelik hazırlığı sonucu. */
export interface TestPushPreparation {
  configured: boolean;
  supported: boolean;
  permission: PushPermissionState;
  /** OneSignal'daki mevcut cihaz abonelik kimliği (henüz yoksa null). */
  subscriptionId: string | null;
}

/**
 * "Test Bildirimi Gönder" butonunun tek seferlik hazırlığı.
 *
 * Döngü, yoklama veya olay dinleyicisi YOKTUR. Sadece izin istenir, ardından
 * `optIn()` çağrılır ve o anda mevcut olan Subscription ID döndürülür.
 * Kimlik henüz atanmadıysa sunucu aktif abonelere yedek gönderim yapar.
 */
export async function preparePushForTest(): Promise<TestPushPreparation> {
  const permission = await getPushPermissionStateAsync();
  const base: TestPushPreparation = {
    configured: permission !== 'unconfigured',
    supported: false,
    permission,
    subscriptionId: null,
  };
  if (permission === 'unconfigured') return base;

  // Android/iOS APK: Web Push API'si yerine OneSignal native aboneliği.
  if (isNativePushPlatform()) {
    const ready = await ensureNativeOneSignalReady();
    if (!ready.ok) return { ...base, configured: false };
    await requestPushPermission();
    return {
      configured: true,
      supported: true,
      permission: await getPushPermissionStateAsync(),
      subscriptionId: OneSignal.User.pushSubscription.id ?? null,
    };
  }

  // iPhone/iPad'de Safari sekmesinde web push çalışmaz.
  if (isIOS() && !isStandalonePWA()) return base;

  const oneSignal = await loadSdk();
  if (!oneSignal) return { ...base, configured: false };

  const supported = oneSignal.Notifications.isPushSupported
    ? oneSignal.Notifications.isPushSupported()
    : typeof window !== 'undefined' && 'Notification' in window;
  if (!supported) return { ...base, supported: false, permission: 'unsupported' };

  try {
    await oneSignal.Notifications.requestPermission();
  } catch (err) {
    console.warn('[OneSignal] Test için izin isteği hatası:', err);
  }

  try {
    await oneSignal.User?.PushSubscription?.optIn();
  } catch (err) {
    console.warn('[OneSignal] Test için opt-in hatası:', err);
  }

  return {
    configured: true,
    supported: true,
    permission: await getPushPermissionStateAsync(),
    subscriptionId: oneSignal.User?.PushSubscription?.id || null,
  };
}

let autoPromptStarted = false;

/**
 * Uygulama açılınca OTOMATİK izin ister — SADECE masaüstünde.
 *
 * Neden mobilde otomatik değil?
 *   • Android Chrome, kullanıcı dokunuşu olmadan açılan izin penceresini
 *     bastırır veya otomatik reddeder (bir daha sormaz).
 *   • iPhone/iPad'de Safari sekmesinde web push API'si hiç yoktur; izin
 *     kutusu ancak "Ana Ekrana Ekle" ile açılan uygulamada çıkabilir.
 * Bu yüzden mobilde kullanıcı ana sayfadaki "Bildirimleri Aç" butonunu
 * kullanır (OneSignal Slidedown).
 */
export function setupAutoPermissionPrompt(): void {
  if (autoPromptStarted || !isPushConfigured()) return;
  autoPromptStarted = true;

  // Android APK'da izni OneSignal native SDK yönetir (Web Notification penceresi açılmaz).
  if (isNativePushPlatform()) return;

  // Mobil ve iOS'ta otomatik istemeyiz: buton/Slidedown akışı kullanılır.
  if (isMobileDevice() || isIOS()) return;

  // 1) Hemen dene (izin daha önce verilmişse anında true döner).
  void requestPushPermission();

  // 2) Tarayıcı etkileşim istediyse: ilk tıklama / tuş / dokunuşta tekrar dene.
  const retryOnGesture = () => {
    if (getPushPermissionState() === 'default') {
      void requestPushPermission();
    }
  };
  window.addEventListener('pointerdown', retryOnGesture, { once: true, passive: true });
  window.addEventListener('keydown', retryOnGesture, { once: true });
}

/** "Bildirimleri Aç" butonu için sonuç tipi. */
export type PushPromptResult =
  | { status: 'granted' }
  | { status: 'denied' }
  /** Slidedown gösterildi; kullanıcının cevabı bekleniyor. */
  | { status: 'prompted' }
  | { status: 'ios-needs-install' }
  | { status: 'unsupported' }
  | { status: 'unconfigured' }
  | { status: 'error'; error: string };

/**
 * "Bildirimleri Aç" butonunun çalıştırdığı akış.
 *
 * Öncelik: OneSignal Slidedown → (yoksa/başarısızsa) native izin isteği.
 * iPhone'da Safari sekmesindeyse native kutu hiç çıkmaz; bu yüzden
 * "Ana Ekrana Ekle" uyarısı döndürülür.
 */
export async function promptPushSlidedown(): Promise<PushPromptResult> {
  if (!isPushConfigured()) return { status: 'unconfigured' };
  if (isNativePushPlatform()) {
    const ready = await ensureNativeOneSignalReady();
    if (!ready.ok) return { status: 'error', error: ready.error || 'OneSignal başlatılamadı.' };
    const accepted = await requestPushPermission();
    if (accepted === null) return { status: 'unconfigured' };
    return accepted ? { status: 'granted' } : { status: 'denied' };
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { status: 'unsupported' };
  }

  // iPhone/iPad: Safari sekmesinde web push API'si çalışmaz.
  if (isIOS() && !isStandalonePWA()) {
    return { status: 'ios-needs-install' };
  }

  if (Notification.permission === 'granted') return { status: 'granted' };
  if (Notification.permission === 'denied') return { status: 'denied' };

  const oneSignal = await loadSdk();
  if (!oneSignal) return { status: 'unsupported' };

  if (oneSignal.Notifications.isPushSupported && !oneSignal.Notifications.isPushSupported()) {
    return { status: 'unsupported' };
  }

  try {
    if (oneSignal.Slidedown?.promptPush) {
      await oneSignal.Slidedown.promptPush();
    } else {
      await oneSignal.Notifications.requestPermission();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[OneSignal] Slidedown hatası, native istek denenecek:', err);
    try {
      await oneSignal.Notifications.requestPermission();
    } catch {
      return { status: 'error', error: message };
    }
  }

  // Slidedown gösterildikten hemen sonra izin hâlâ 'default' olabilir;
  // kullanıcının cevabı permissionChange olayı ile arayüze yansır.
  const state = getPushPermissionState();
  if (state === 'granted') return { status: 'granted' };
  if (state === 'denied') return { status: 'denied' };
  return { status: 'prompted' };
}

/* --------------------------------------------------------------------------
 * KULLANICI BAĞLAMA
 * ------------------------------------------------------------------------ */
/** Giriş yapan kullanıcıyı bu cihaza bağlar ve hedefleme etiketlerini yazar. */
export async function initPushForUser(
  userId: string,
  tags?: PushUserTags
): Promise<void> {
  const oneSignal = await loadSdk();
  if (!oneSignal) return;
  try {
    await oneSignal.login(userId);
  } catch (err) {
    console.warn('[OneSignal] login hatası:', err);
  }

  // Sunucu, dizgi dışı bildirimleri bu etiketle ayıklar; dizgi bildirimleri
  // yalnızca `role = 'dizgi'` cihazlarına gönderilir. Etiketler cihaz başınadır.
  if (!oneSignal.User) return;
  const hamRol = String(tags?.role || '');
  const isDizgi = isDizgiRole(hamRol);
  const isAdmin =
    !!tags?.isFounder ||
    hamRol === 'Yönetici' ||
    hamRol === 'Müdür' ||
    hamRol === 'admin';
  const role = isDizgi ? 'dizgi' : isAdmin ? 'admin' : 'technician';
  // Hedefli bildirimler için ayrıntılı birim etiketi: smd / dip / dizgi /
  // montaj / yonetici. Eski `role` etiketi geriye dönük uyumluluk için kalır.
  const birim = notificationUnit(hamRol);
  const kaliteKontrolHedefi = birim === 'montaj' || birim === 'yonetici';
  // Eski genel `dizgi` hesabı hem SMD hem DIP akışını izler.
  const smdAkisi = birim === 'smd' || birim === 'dizgi';
  const dipAkisi = birim === 'dip' || birim === 'dizgi';
  try {
    // Sunucu filtreleriyle BİREBİR eşleşen etiketler. Bunlar olmadan
    // `approved = true` / `user_id != actor` / `role != dizgi` filtreleri
    // hiçbir cihazı eşleştirmez ve kapalı uygulamaya push gitmez.
    await oneSignal.User.addTags({
      user_id: userId,
      email: String(tags?.email || '').trim(),
      role,
      birim,
      // Hedefli akış etiketleri: yalnız ilgili atölye cihazı eşleşir.
      smd: smdAkisi ? 'true' : 'false',
      dip: dipAkisi ? 'true' : 'false',
      // Kalite kontrol beklemesi yalnız Montaj Ekibi + Müdür/Yönetici'ye gider.
      kk: kaliteKontrolHedefi ? 'true' : 'false',
      approved: String(tags?.approvalStatus || '') === 'approved' ? 'true' : 'false',
      // Geriye dönük uyumluluk: eski cihazlarda bu anahtarlar kullanılıyordu.
      ewatt_role: role,
      ewatt_birim: birim,
      ewatt_user_id: userId,
      ewatt_name: String(tags?.fullName || '').slice(0, 60),
    });
  } catch (err) {
    console.warn('[OneSignal] etiket yazma hatası:', err);
  }
}

/** Çıkışta cihaz-kullanıcı bağını kaldırır. */
export async function logoutPush(): Promise<void> {
  const oneSignal = await loadSdk();
  if (!oneSignal) return;
  try {
    await oneSignal.logout();
  } catch (err) {
    console.warn('[OneSignal] logout hatası:', err);
  }
}

/* --------------------------------------------------------------------------
 * GÖNDERME
 * Sunucudaki /api/notify'a gider. REST anahtarı istemcide yoktur.
 * Netlify'da bu yol Netlify Function'a yönlenir (netlify.toml).
 * ------------------------------------------------------------------------ */
export async function sendTeamPush(
  accessToken: string,
  payload: {
    title?: string;
    message: string;
    /** Siparişi oluşturan kullanıcının ID'si (bildirimin ikinci hedefi). */
    creatorId?: string;
    /** Bildirime tıklanınca açılacak adres. */
    url?: string;
    /** Sunucu hedeflemesi için kategori; 'dizgi' yalnızca dizgi cihazlarına gider. */
    category?: 'dizgi';
    /** notify.mjs bildirim tipi (ör. 'dizgi'); verilmezse sunucu 'onay' kullanır. */
    tip?: string;
    /** Test isteğinde işlemi yapan cihaz da alıcıya dahil edilir. */
    test?: boolean;
  }
): Promise<PushResult> {
  try {
    const res = await fetch(resolveNotifyEndpoint(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        ...payload,
        tip: payload.tip || (payload.category === 'dizgi' ? 'dizgi' : undefined),
        detay: payload.message,
        test: payload.test === true,
      }),
    });

    const data = (await res.json().catch(() => null)) as
      | { error?: string; detail?: unknown; errors?: string[]; recipients?: number }
      | null;

    if (!res.ok) {
      const detail =
        typeof data?.detail === 'string'
          ? data.detail
          : data?.detail
            ? JSON.stringify(data.detail)
            : '';
      return {
        ok: false,
        error: [data?.error || `Bildirim sunucusu HTTP ${res.status}`, detail]
          .filter(Boolean)
          .join(' — '),
      };
    }

    if (data?.errors?.length) {
      return { ok: false, error: String(data.errors[0]) };
    }

    return { ok: true, recipients: data?.recipients };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[Push] İstek hatası:', message);
    return { ok: false, error: `Bildirim sunucusuna ulaşılamadı: ${message}` };
  }
}
