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
/** Init sonrası sessiz opt-in'in yalnızca bir kez planlanmasını sağlar. */
let autoOptInScheduled = false;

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

/**
 * Bildirim izni ister.
 * Dönüş: true = izinli, false = verilmedi/desteklenmiyor,
 *        null = OneSignal yapılandırılmamış (App ID eksik).
 */
export async function requestPushPermission(): Promise<boolean | null> {
  const oneSignal = await loadSdk();
  if (!oneSignal) return null;

  try {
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
  const permission = getPushPermissionState();
  const base: TestPushPreparation = {
    configured: permission !== 'unconfigured',
    supported: false,
    permission,
    subscriptionId: null,
  };
  if (permission === 'unconfigured') return base;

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
    permission: getPushPermissionState(),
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
