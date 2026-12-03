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
import { isDizgiRole } from './lib/roles';

export interface PushResult {
  ok: boolean;
  /** Başarısızlıkta kullanıcıya gösterilecek gerçek hata mesajı. */
  error?: string;
  /** OneSignal'ın bildirdiği alıcı cihaz sayısı. */
  recipients?: number;
}

/** OneSignal v16 `User.PushSubscription` — cihaz aboneliği (opt-in) durumu. */
interface SdkPushSubscription {
  /** Cihazın OneSignal Subscription ID'si; SDK hazır olana kadar null olabilir. */
  id?: string | null;
  /** FCM/APNs push token'ı; abonelik tamamlanana kadar null olabilir. */
  token?: string | null;
  /** true ise cihaz OneSignal tarafında "subscribed" durumundadır. */
  optedIn?: boolean;
  optIn: () => Promise<void>;
  optOut?: () => Promise<void>;
  addEventListener?: (event: string, listener: (event: unknown) => void) => void;
}

type OneSignalSdk = {
  init: (options: Record<string, unknown>) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  logout: () => Promise<void>;
  Notifications: {
    permission: boolean;
    isPushSupported?: () => boolean;
    requestPermission: () => Promise<boolean>;
    addEventListener: (event: string, listener: (event: unknown) => void) => void;
  };
  Slidedown?: {
    promptPush: (options?: { force?: boolean }) => Promise<void>;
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

/** OneSignal App ID tanımlı mı? (App ID herkese açıktır, gizli değildir.) */
export function isPushConfigured(): boolean {
  return (
    APP_ID.length > 0 &&
    !APP_ID.includes('%') &&
    !APP_ID.toUpperCase().startsWith('BURAYA')
  );
}

/** İzin veya abonelik durumu değiştiğinde arayüzü haberdar eden olay. */
const PUSH_STATE_EVENT = 'ewatt:push-state';

/**
 * Arayüze "izin/abonelik değişti" bilgisini yayar. Geriye dönük uyumluluk
 * için hem eski `ewatt:push-permission` hem yeni `ewatt:push-state` olayı
 * gönderilir; mevcut dinleyiciler bozulmaz.
 */
function dispatchPushState(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('ewatt:push-permission'));
  window.dispatchEvent(new Event(PUSH_STATE_EVENT));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** Aynı sayfa yüklemesinde Slidedown'un tekrar tekrar açılmasını engeller. */
let promptShownThisPage = false;

/* --------------------------------------------------------------------------
 * ZİL SESİ
 * Dosya gerektirmez (WebAudio ile üretilir). Bildirimi ALAN cihazda çalar.
 * ------------------------------------------------------------------------ */
let lastSoundAt = 0;

export function playNotificationSound(): void {
  // Aynı olay hem Supabase Realtime hem OneSignal foreground olayıyla
  // gelebilir; kısa bir pencerede tekrar çalmayı engeller.
  const now = Date.now();
  if (now - lastSoundAt < 1500) return;
  lastSoundAt = now;
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;

    // 1. yüksek ping (E5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.2, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    // 2. çan sesi (B5)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(987.77, now + 0.12);
    gain2.gain.setValueAtTime(0.25, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.7);
  } catch {
    // Ses çalınamazsa uygulama çalışmaya devam eder.
  }
}

/* --------------------------------------------------------------------------
 * SDK YÜKLEME + BAŞLATMA (index.html'de ayrı script gerekmez)
 * ------------------------------------------------------------------------ */
function loadSdk(): Promise<OneSignalSdk | null> {
  if (typeof window === 'undefined' || !isPushConfigured()) {
    return Promise.resolve(null);
  }
  if (window.__ewattOneSignal) return window.__ewattOneSignal;

  window.__ewattOneSignal = new Promise<OneSignalSdk | null>((resolve) => {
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
            dispatchPushState();
          });
        } catch (err) {
          console.warn('[OneSignal] permissionChange dinleyicisi eklenemedi:', err);
        }

        // Abonelik (opt-in / token / Subscription ID) değiştiğinde arayüzü
        // haberdar et. Butonlar ve Test Bildirimi güncel kimliği görsün.
        try {
          oneSignal.User?.PushSubscription?.addEventListener?.('change', () => {
            dispatchPushState();
          });
        } catch (err) {
          console.warn('[OneSignal] pushSubscription dinleyicisi eklenemedi:', err);
        }

        // Başlatma biter bitmez aboneliği hazırla:
        //  • izin verilmiş ama opt-in kapalıysa otomatik optIn,
        //  • izin henüz verilmemişse (masaüstü + mobil) Slidedown göster.
        void autoEnsurePushAfterInit(oneSignal);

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

/** Mevcut bildirim izin durumu (arayüzde göstermek için). */
export function getPushPermissionState(): PushPermissionState {
  if (!isPushConfigured()) return 'unconfigured';
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission as 'granted' | 'denied' | 'default';
}

/**
 * İzin durumu değişince arayüzü haberdar eder.
 * Dönüş: dinleyiciyi kaldıran fonksiyon.
 */
export function onPushPermissionChange(
  callback: (state: PushPermissionState) => void
): () => void {
  const handler = () => callback(getPushPermissionState());
  window.addEventListener('ewatt:push-permission', handler);
  return () => window.removeEventListener('ewatt:push-permission', handler);
}

/** OneSignal cihaz aboneliğinin anlık durumu. */
export interface PushSubscriptionState {
  configured: boolean;
  supported: boolean;
  permission: PushPermissionState;
  /** OneSignal tarafında "subscribed" mı? */
  optedIn: boolean;
  /** Bu tarayıcının OneSignal Subscription ID'si (hazır değilse null). */
  subscriptionId: string | null;
}

function emptySubscriptionState(permission: PushPermissionState): PushSubscriptionState {
  return {
    configured: permission !== 'unconfigured',
    supported: permission === 'granted' || permission === 'default' || permission === 'denied',
    permission,
    optedIn: false,
    subscriptionId: null,
  };
}

/**
 * Abonelik kimliği SDK tarafından biraz gecikmeyle atanabilir. Kimlik
 * gelene kadar (en fazla `timeoutMs`) bekler. `change` olayı ve kısa
 * yoklama birlikte kullanılır; böylece Test Bildirimi butonu her zaman
 * güncel `subscription_id` ile gönderim yapar.
 */
async function waitForSubscriptionId(
  oneSignal: OneSignalSdk,
  timeoutMs = 8000
): Promise<string | null> {
  const subscription = oneSignal.User?.PushSubscription;
  if (!subscription) return null;
  if (subscription.id) return subscription.id;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (id: string | null) => {
      if (settled) return;
      settled = true;
      resolve(id);
    };
    try {
      subscription.addEventListener?.('change', () => {
        if (subscription.id) finish(subscription.id);
      });
    } catch {
      // Dinleyici eklenemezse yoklama yeterlidir.
    }

    const startedAt = Date.now();
    const poll = () => {
      if (settled) return;
      if (subscription.id) {
        finish(subscription.id);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        finish(null);
        return;
      }
      window.setTimeout(poll, 250);
    };
    poll();
  });
}

/** Tarayıcı + SDK abonelik durumunu okur (izin istemez). */
export async function getPushSubscriptionState(): Promise<PushSubscriptionState> {
  const permission = getPushPermissionState();
  if (!isPushConfigured()) return emptySubscriptionState(permission);

  const oneSignal = await loadSdk();
  if (!oneSignal) return emptySubscriptionState(permission);

  const supported = oneSignal.Notifications.isPushSupported
    ? oneSignal.Notifications.isPushSupported()
    : typeof window !== 'undefined' && 'Notification' in window;
  const subscription = oneSignal.User?.PushSubscription;

  return {
    configured: true,
    supported,
    permission,
    optedIn: subscription?.optedIn === true,
    subscriptionId: subscription?.id || null,
  };
}

export interface EnsurePushOptions {
  /**
   * İzin yoksa native izin penceresini göster. Kullanıcı tıklamasıyla
   * çağrılmalıdır (Test Bildirimi butonu gibi). false ise Slidedown kullanılır.
   */
  interactive?: boolean;
  /** Slidedown geri sayımını yok say (butonla açılan akışlar için). */
  force?: boolean;
}

/**
 * Cihaz aboneliğini "gönderime hazır" hale getirir:
 *  1. Native izin yoksa ister (interactive) veya Slidedown gösterir.
 *  2. İzin verilmiş ama `PushSubscription.optedIn === false` ise `optIn()`.
 *  3. Subscription ID atanana kadar kısa süre bekler.
 */
export async function ensurePushSubscription(
  options: EnsurePushOptions = {}
): Promise<PushSubscriptionState> {
  const permissionBefore = getPushPermissionState();
  if (!isPushConfigured()) return emptySubscriptionState('unconfigured');
  if (permissionBefore === 'unsupported') return emptySubscriptionState('unsupported');

  // iPhone/iPad'de Safari sekmesi web push'a kapalıdır; kurulum gerekir.
  if (isIOS() && !isStandalonePWA()) {
    return { ...emptySubscriptionState(permissionBefore), supported: false };
  }

  const oneSignal = await loadSdk();
  if (!oneSignal) return emptySubscriptionState(permissionBefore);

  const supported = oneSignal.Notifications.isPushSupported
    ? oneSignal.Notifications.isPushSupported()
    : 'Notification' in window;
  if (!supported) {
    return emptySubscriptionState('unsupported');
  }

  const subscription = oneSignal.User?.PushSubscription;

  const optInIfNeeded = async () => {
    if (!subscription || subscription.optedIn === true) return;
    try {
      await subscription.optIn();
    } catch (err) {
      console.warn('[OneSignal] optIn hatası:', err);
    }
  };

  // 1) İzin akışı. `interactive` ise native pencere doğrudan açılır.
  if (Notification.permission === 'default') {
    try {
      if (options.interactive) {
        await oneSignal.Notifications.requestPermission();
      } else if (promptShownThisPage) {
        // Aynı sayfa yüklemesinde ikinci kez Slidedown gösterme.
      } else if (oneSignal.Slidedown?.promptPush) {
        promptShownThisPage = true;
        await oneSignal.Slidedown.promptPush(options.force ? { force: true } : undefined);
      } else {
        await oneSignal.Notifications.requestPermission();
      }
    } catch (err) {
      console.warn('[OneSignal] İzin istemi hatası, native istek denenecek:', err);
      try {
        await oneSignal.Notifications.requestPermission();
      } catch {
        // İzin alınamadı; aşağıdaki durum döndürülür.
      }
    }
  }

  // 2) İzin verildiyse cihazı OneSignal'da "subscribed" duruma getir.
  if (Notification.permission === 'granted') {
    await optInIfNeeded();
  }

  // 3) Subscription ID'yi bekle (izin yoksa kısa bekle).
  const subscriptionId = await waitForSubscriptionId(
    oneSignal,
    Notification.permission === 'granted' ? 8000 : 1500
  );

  const state: PushSubscriptionState = {
    configured: true,
    supported,
    permission: getPushPermissionState(),
    optedIn: subscription?.optedIn === true,
    subscriptionId,
  };

  dispatchPushState();
  return state;
}

/**
 * OneSignal init tamamlandığında çağrılır. Kullanıcı izin vermişse cihazı
 * otomatik opt-in yapar; izin henüz yoksa Slidedown gösterir. Mobilde de
 * çalışır (Android Chrome ve iOS ana ekran uygulaması desteklenir).
 */
let autoEnsureStarted = false;
async function autoEnsurePushAfterInit(oneSignal: OneSignalSdk): Promise<void> {
  if (autoEnsureStarted) return;
  autoEnsureStarted = true;

  try {
    if (isIOS() && !isStandalonePWA()) return;
    const supported = oneSignal.Notifications.isPushSupported
      ? oneSignal.Notifications.isPushSupported()
      : 'Notification' in window;
    if (!supported) return;

    if (Notification.permission === 'granted') {
      const subscription = oneSignal.User?.PushSubscription;
      if (subscription && subscription.optedIn !== true) {
        await subscription.optIn(); // İzin var, opt-in kapalı → otomatik abone et.
      }
      await waitForSubscriptionId(oneSignal, 8000);
      dispatchPushState();
      return;
    }

    if (Notification.permission === 'default') {
      await ensurePushSubscription(); // Slidedown (geri sayımlı) gösterilir.
    }
  } catch (err) {
    console.warn('[OneSignal] Otomatik abonelik hazırlığı başarısız:', err);
  }
}

/**
 * Bildirim izni ister. İzin verilirse cihazı otomatik opt-in yapar ve
 * Subscription ID atanmasını bekler. Dönüş: true = izinli, false = verilmedi,
 * null = OneSignal yapılandırılmamış.
 */
export async function requestPushPermission(): Promise<boolean | null> {
  const state = await ensurePushSubscription({ interactive: true, force: true });
  if (!state.configured) return null;
  return state.permission === 'granted';
}

let autoPromptStarted = false;

/**
 * Uygulama açılınca izin/abonelik hazırlığı. SDK init sırasında Slidedown
 * otomatik gösterildiği için burada yalnızca masaüstünde anında native
 * deneme ve ilk kullanıcı etkileşiminde yedek deneme yapılır.
 */
export function setupAutoPermissionPrompt(): void {
  if (autoPromptStarted || !isPushConfigured()) return;
  autoPromptStarted = true;

  if (isMobileDevice() || isIOS()) return;

  // 1) Hemen dene (izin daha önce verilmişse opt-in de tamamlanır).
  void ensurePushSubscription();

  // 2) Tarayıcı etkileşim istediyse: ilk tıklama / tuş / dokunuşta tekrar dene.
  const retryOnGesture = () => {
    if (getPushPermissionState() === 'default') {
      void ensurePushSubscription({ interactive: true });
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
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { status: 'unsupported' };
  }

  // iPhone/iPad: Safari sekmesinde web push API'si çalışmaz.
  if (isIOS() && !isStandalonePWA()) {
    return { status: 'ios-needs-install' };
  }

  // İzin zaten verilmişse cihazın opt-in durumunu da tamamla.
  if (Notification.permission === 'granted') {
    await ensurePushSubscription();
    return { status: 'granted' };
  }
  if (Notification.permission === 'denied') return { status: 'denied' };

  const oneSignal = await loadSdk();
  if (!oneSignal) return { status: 'unsupported' };

  if (oneSignal.Notifications.isPushSupported && !oneSignal.Notifications.isPushSupported()) {
    return { status: 'unsupported' };
  }

  try {
    if (oneSignal.Slidedown?.promptPush) {
      // Butonla açıldığı için OneSignal geri sayımını yok say.
      await oneSignal.Slidedown.promptPush({ force: true });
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
  if (state === 'granted') {
    await ensurePushSubscription();
    return { status: 'granted' };
  }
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

  // İzin verilmişse cihazı OneSignal'da "subscribed" duruma getir. Bazı
  // durumlarda (logout/oturum geri yükleme) izin açık kalırken `optedIn`
  // false olabilir; bu, "All included players are not subscribed" hatasının
  // başlıca nedenidir. Etiketlerden önce opt-in tamamlanır.
  const subscription = oneSignal.User.PushSubscription;
  if (subscription && typeof Notification !== 'undefined' && Notification.permission === 'granted' && subscription.optedIn !== true) {
    try {
      await subscription.optIn();
    } catch (err) {
      console.warn('[OneSignal] optIn hatası:', err);
    }
  }

  const hamRol = String(tags?.role || '');
  const isDizgi = isDizgiRole(hamRol);
  const isAdmin =
    !!tags?.isFounder ||
    hamRol === 'Yönetici' ||
    hamRol === 'Müdür' ||
    hamRol === 'admin';
  const role = isDizgi ? 'dizgi' : isAdmin ? 'admin' : 'technician';
  try {
    // Sunucu filtreleriyle BİREBİR eşleşen etiketler. Bunlar olmadan
    // `approved = true` / `user_id != actor` / `role != dizgi` filtreleri
    // hiçbir cihazı eşleştirmez ve kapalı uygulamaya push gitmez.
    await oneSignal.User.addTags({
      user_id: userId,
      email: String(tags?.email || '').trim(),
      role,
      approved: String(tags?.approvalStatus || '') === 'approved' ? 'true' : 'false',
      // Geriye dönük uyumluluk: eski cihazlarda bu anahtarlar kullanılıyordu.
      ewatt_role: role,
      ewatt_user_id: userId,
      ewatt_name: String(tags?.fullName || '').slice(0, 60),
    });
  } catch (err) {
    console.warn('[OneSignal] etiket yazma hatası:', err);
  }

  dispatchPushState();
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
    /** Bu cihazın OneSignal Subscription ID'si; verilirse doğrudan hedeflenir. */
    subscriptionId?: string;
  }
): Promise<PushResult> {
  try {
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        ...payload,
        subscription_id: payload.subscriptionId,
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
