/**
 * TarayÄ±cÄ± bildirimleri, Web Push aboneliÄŸi ve gÃ¶nderim kÃ¶prÃ¼sÃ¼.
 *
 * - Ä°zin isteÄŸi giriÅŸten sonra yapÄ±lÄ±r; izin verilmezse uygulama iÃ§i
 *   bildirimler Ã§alÄ±ÅŸmaya devam eder.
 * - AÃ§Ä±k anahtar Ã¶nce VITE_VAPID_PUBLIC_KEY'den okunur; boÅŸsa sunucu
 *   GET uÃ§ noktasÄ±na dÃ¼ÅŸÃ¼lÃ¼r. Ã–zel anahtar istemciye hiÃ§ gelmez.
 * - Abonelik, endpoint benzersiz olacak ÅŸekilde `push_subscriptions`
 *   tablosuna upsert edilir. AynÄ± cihazda Ã§Ä±kÄ±ÅŸ/giriÅŸte tekrar kaydedilir,
 *   duplicate oluÅŸmaz.
 * - GÃ¶nderim istemciden deÄŸil sunucudan yapÄ±lÄ±r; bu modÃ¼l sadece
 *   bildirim isteÄŸini /api/push veya Netlify Function'a iletir.
 */

import { supabase } from '../supabaseClient';
import { EWATT_APP_ICON_SRC } from './brand';

export interface PushSubscriptionData {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
}

const BASE = import.meta.env.BASE_URL || '/';
const SW_PATH = `${BASE}ewatt-push/sw.js`;
const SW_SCOPE = `${BASE}ewatt-push/`;
/** Netlify kaldÄ±rÄ±ldÄ±: tÃ¼m istekler doÄŸrudan Vercel Function'a gider. */
const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';
function resolvePushEndpoint(): string {
  const configured = String(import.meta.env.VITE_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  const base = configured || CANLI_SITE_URL;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return '/api/push';
    try {
      if (configured && new URL(base).host === window.location.host) return '/api/push';
    } catch { /* fallthrough */ }
  }
  return `${base}/api/push`;
}
const ENDPOINTS = [resolvePushEndpoint()];
const VITE_PUBLIC_KEY = String(import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();

let currentUserId = '';
let currentUserEmail = '';
let currentUserRole = '';
let refreshListenerAttached = false;

export function setPushUser(userId: string, email = '', role = ''): void {
  currentUserId = userId;
  currentUserEmail = email;
  currentUserRole = role;
}

export function clearPushUser(): void {
  currentUserId = '';
  currentUserEmail = '';
  currentUserRole = '';
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/** KullanÄ±cÄ± giriÅŸinden sonra Ã§aÄŸrÄ±lÄ±r. Reddedilirse uygulama iÃ§i bildirim yeterlidir. */
export async function requestBrowserPermission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) return 'denied';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Eski daÄŸÄ±tÄ±mlardan kalmÄ±ÅŸ, artÄ±k var olmayan `/sw.js` kayÄ±tlarÄ±nÄ± temizler.
 * OneSignal'Ä±n kÃ¶k kapsamdaki worker'larÄ±na ve `/ewatt-push/` worker'Ä±na
 * dokunulmaz; aksi halde kapalÄ± uygulama / kilitli telefon bildirimleri bozulur.
 */
async function cleanupStaleServiceWorkers(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    for (const registration of registrations) {
      const script = new URL(registration.active?.scriptURL || registration.installing?.scriptURL || registration.waiting?.scriptURL || '').pathname;
      const stale = script === '/sw.js' || script === '/sw.js.map';
      if (stale) await registration.unregister();
    }
  } catch {
    // Eski kayÄ±t okunamadÄ±ysa yeni kayÄ±t yine de denenir.
  }
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  await cleanupStaleServiceWorkers();
  try {
    // OneSignal kendi worker'Ä±nÄ± kÃ¶k kapsamda ayrÄ±ca kaydeder. Bu kayÄ±t yalnÄ±zca
    // kendi alt kapsamÄ±mÄ±z iÃ§indir; ikisi birbirinin Ã¼zerine yazmaz.
    return await navigator.serviceWorker.register(SW_PATH, { scope: SW_SCOPE });
  } catch {
    return null;
  }
}

async function fetchServerPublicKey(): Promise<string> {
  for (const endpoint of ENDPOINTS) {
    try {
      const res = await fetch(endpoint);
      if (!res.ok) continue;
      const data = (await res.json()) as { publicKey?: string };
      if (data?.publicKey) return data.publicKey;
    } catch {
      // Sonraki uÃ§ noktayÄ± dene.
    }
  }
  return '';
}

export async function getVapidPublicKey(): Promise<string> {
  return VITE_PUBLIC_KEY || (await fetchServerPublicKey());
}

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** AboneliÄŸi endpoint benzersizliÄŸi ile tablodaki kayda yazar/gÃ¼nceller. */
async function saveSubscription(subscription: PushSubscription): Promise<void> {
  const json = subscription.toJSON() as PushSubscriptionData;
  if (!json?.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;

  // Hata mesajÄ±nda endpoint/anahtar geÃ§ebileceÄŸi iÃ§in yalnÄ±zca kod loglanÄ±r.
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      user_email: currentUserEmail || null,
      // Sunucu, dizgi dÄ±ÅŸÄ± bildirimleri bu etiketli cihazlara gÃ¶ndermez.
      role: currentUserRole || null,
    },
    { onConflict: 'endpoint' }
  );
  if (error) console.error('Push aboneliÄŸi kaydedilemedi (kod:', error.code || 'bilinmeyen', ')');
}

async function removeSubscription(subscription: PushSubscription): Promise<void> {
  const endpoint = subscription.toJSON()?.endpoint;
  if (!endpoint) return;
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) console.error('Push aboneliÄŸi silinemedi (kod:', error.code || 'bilinmeyen', ')');
}

/** Service worker abonelik yenilendiÄŸinde istemciye gelen mesajÄ± dinler. */
function attachRefreshListener(): void {
  if (refreshListenerAttached || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  refreshListenerAttached = true;
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.type === 'EWATT_PUSH_REFRESH' && currentUserId) {
      void enablePushForUser(currentUserId, currentUserEmail, currentUserRole);
    }
  });
}

/** Ä°zin + service worker + VAPID aÃ§Ä±k anahtarÄ± ile abone olur ve kaydeder. */
export async function enablePushForUser(userId: string, userEmail = '', role = ''): Promise<void> {
  setPushUser(userId, userEmail, role);
  attachRefreshListener();
  if (!isPushSupported()) return;

  const permission = await requestBrowserPermission();
  if (permission !== 'granted') return;

  const registration = await registerServiceWorker();
  if (!registration) return;

  const publicKey = await getVapidPublicKey();
  if (!publicKey) return;

  try {
    // Zaten abone olunmuÅŸsa yenisini oluÅŸturma; endpoint aynÄ± kalÄ±r, upsert duplicate etmez.
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      }));
    await saveSubscription(subscription);
  } catch {
    // Ä°zin/anahtar/tablo hatasÄ±: uygulama iÃ§i bildirimlerle devam edilir.
  }
}

/** Ã‡Ä±kÄ±ÅŸta yalnÄ±zca bu cihazÄ±n kaydÄ±nÄ± siler ve aboneliÄŸi sonlandÄ±rÄ±r. */
export async function disablePushForUser(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const registration = await navigator.serviceWorker.getRegistration(SW_SCOPE);
      const existing = await registration?.pushManager.getSubscription();
      if (existing) {
        await removeSubscription(existing);
        await existing.unsubscribe();
      }
    }
  } catch {
    // Ã‡Ä±kÄ±ÅŸ akÄ±ÅŸÄ± etkilenmez.
  }
  clearPushUser();
}

/** Sekme aÃ§Ä±kken anlÄ±k tarayÄ±cÄ± bildirimi. */
export function showBrowserNotification(title: string, body: string): void {
  // Windows EXE: ana süreç üzerinden gerçek Windows yerel bildirimi göster
  // (pencere tepside gizliyken de çalışır).
  const desktop = (window as unknown as { ewattDesktop?: { notify?: (p: { title: string; body: string }) => Promise<unknown> } }).ewattDesktop;
  if (desktop?.notify) {
    void Promise.resolve(desktop.notify({ title, body })).catch(() => undefined);
    return;
  }
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const notification = new Notification(title, {
      body,
      tag: 'ewatt-bildirim',
      icon: EWATT_APP_ICON_SRC,
    });
    window.setTimeout(() => notification.close(), 6000);
  } catch {
    // Mobil tarayÄ±cÄ±larda yerel Notification API desteklenmeyebilir;
    // service worker push bildirimi devreye girer.
  }
}

/** Bildirim isteÄŸini sunucuya iletir; hedefleme sunucuda yapÄ±lÄ±r. */
export async function sendPush(input: {
  title: string;
  body: string;
  category?: 'dizgi';
  /** Hedef atÃ¶lye birimi; verilirse yalnÄ±z o birim cihazlarÄ±na gider. */
  target?: 'all' | 'smd' | 'dip' | 'kk';
}): Promise<void> {
  let token: string | undefined;
  try {
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token;
  } catch {
    token = undefined;
  }
  if (!token) {
    console.warn('Push bildirimi atlandÄ±: aktif Supabase oturumu yok.');
    return;
  }

  for (const endpoint of ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: input.title,
          body: input.body,
          category: input.category || null,
          target: input.target && input.target !== 'all' ? input.target : null,
          url: '/',
        }),
      });
      if (res.ok) return;
    } catch {
      // Sonraki uÃ§ noktayÄ± dene.
    }
  }
}



