/**
 * Tarayıcı bildirimleri, Web Push aboneliği ve gönderim köprüsü.
 *
 * - İzin isteği girişten sonra yapılır; izin verilmezse uygulama içi
 *   bildirimler çalışmaya devam eder.
 * - Açık anahtar önce VITE_VAPID_PUBLIC_KEY'den okunur; boşsa sunucu
 *   GET uç noktasına düşülür. Özel anahtar istemciye hiç gelmez.
 * - Abonelik, endpoint benzersiz olacak şekilde `push_subscriptions`
 *   tablosuna upsert edilir. Aynı cihazda çıkış/girişte tekrar kaydedilir,
 *   duplicate oluşmaz.
 * - Gönderim istemciden değil sunucudan yapılır; bu modül sadece
 *   bildirim isteğini /api/push veya Netlify Function'a iletir.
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
/** Netlify kaldırıldı: tüm istekler doğrudan Vercel Function'a gider. */
const ENDPOINTS = ['/api/push'];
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

/** Kullanıcı girişinden sonra çağrılır. Reddedilirse uygulama içi bildirim yeterlidir. */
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
 * Eski dağıtımlardan kalmış, artık var olmayan `/sw.js` kayıtlarını temizler.
 * OneSignal'ın kök kapsamdaki worker'larına ve `/ewatt-push/` worker'ına
 * dokunulmaz; aksi halde kapalı uygulama / kilitli telefon bildirimleri bozulur.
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
    // Eski kayıt okunamadıysa yeni kayıt yine de denenir.
  }
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  await cleanupStaleServiceWorkers();
  try {
    // OneSignal kendi worker'ını kök kapsamda ayrıca kaydeder. Bu kayıt yalnızca
    // kendi alt kapsamımız içindir; ikisi birbirinin üzerine yazmaz.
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
      // Sonraki uç noktayı dene.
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

/** Aboneliği endpoint benzersizliği ile tablodaki kayda yazar/günceller. */
async function saveSubscription(subscription: PushSubscription): Promise<void> {
  const json = subscription.toJSON() as PushSubscriptionData;
  if (!json?.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;

  // Hata mesajında endpoint/anahtar geçebileceği için yalnızca kod loglanır.
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      user_email: currentUserEmail || null,
      // Sunucu, dizgi dışı bildirimleri bu etiketli cihazlara göndermez.
      role: currentUserRole || null,
    },
    { onConflict: 'endpoint' }
  );
  if (error) console.error('Push aboneliği kaydedilemedi (kod:', error.code || 'bilinmeyen', ')');
}

async function removeSubscription(subscription: PushSubscription): Promise<void> {
  const endpoint = subscription.toJSON()?.endpoint;
  if (!endpoint) return;
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) console.error('Push aboneliği silinemedi (kod:', error.code || 'bilinmeyen', ')');
}

/** Service worker abonelik yenilendiğinde istemciye gelen mesajı dinler. */
function attachRefreshListener(): void {
  if (refreshListenerAttached || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  refreshListenerAttached = true;
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    if (event.data?.type === 'EWATT_PUSH_REFRESH' && currentUserId) {
      void enablePushForUser(currentUserId, currentUserEmail, currentUserRole);
    }
  });
}

/** İzin + service worker + VAPID açık anahtarı ile abone olur ve kaydeder. */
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
    // Zaten abone olunmuşsa yenisini oluşturma; endpoint aynı kalır, upsert duplicate etmez.
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      }));
    await saveSubscription(subscription);
  } catch {
    // İzin/anahtar/tablo hatası: uygulama içi bildirimlerle devam edilir.
  }
}

/** Çıkışta yalnızca bu cihazın kaydını siler ve aboneliği sonlandırır. */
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
    // Çıkış akışı etkilenmez.
  }
  clearPushUser();
}

/** Sekme açıkken anlık tarayıcı bildirimi. */
export function showBrowserNotification(title: string, body: string): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const notification = new Notification(title, {
      body,
      tag: 'ewatt-bildirim',
      icon: EWATT_APP_ICON_SRC,
    });
    window.setTimeout(() => notification.close(), 6000);
  } catch {
    // Mobil tarayıcılarda yerel Notification API desteklenmeyebilir;
    // service worker push bildirimi devreye girer.
  }
}

/** Bildirim isteğini sunucuya iletir; hedefleme sunucuda yapılır. */
export async function sendPush(input: {
  title: string;
  body: string;
  category?: 'dizgi';
  /** Hedef atölye birimi; verilirse yalnız o birim cihazlarına gider. */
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
    console.warn('Push bildirimi atlandı: aktif Supabase oturumu yok.');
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
      // Sonraki uç noktayı dene.
    }
  }
}
