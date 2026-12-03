/**
 * OneSignal push gönderim ucu (Vercel Function).
 *
 * - Yalnızca giriş yapmış VE onaylanmış kullanıcı bildirim gönderebilir.
 * - REST API anahtarı process.env içinde kalır; istemciye hiç gönderilmez.
 * - `category === 'dizgi'` ise yalnızca `role = dizgi`, aksi halde
 *   `role != dizgi` etiketli onaylı cihazlara gönderilir.
 * - İşlemi yapan kişinin kendi cihazı dışlanır; test isteğinde dışlanmaz.
 * - OneSignal App ayarındaki `chrome_web_origin` gerekiyorsa REST API ile
 *   otomatik olarak canlı site adresine çekilir (panel ayarı gerekmez).
 */
import {
  CANLI_SITE_URL,
  VercelRequest,
  VercelResponse,
  getBearerToken,
  isApproved,
  json,
  readBody,
  verifyToken,
} from '../lib/vercelApi';

const ONESIGNAL_APP_ID = String(
  process.env.ONESIGNAL_APP_ID || process.env.VITE_ONESIGNAL_APP_ID || ''
).trim();
const ONESIGNAL_REST_API_KEY = String(process.env.ONESIGNAL_REST_API_KEY || '').trim();
const ONESIGNAL_ORGANIZATION_API_KEY = String(
  process.env.ONESIGNAL_ORGANIZATION_API_KEY || ''
).trim();
const ONESIGNAL_ORGANIZATION_ID = String(process.env.ONESIGNAL_ORGANIZATION_ID || '').trim();

const APP_URL = `https://api.onesignal.com/apps/${ONESIGNAL_APP_ID}`;
const ICON_URL = `${CANLI_SITE_URL}/icon-192.png`;

const BILDIRIM_TIPLERI: Record<string, { baslik: string; sekme: string }> = {
  teknik_servis: { baslik: 'Teknik Servise Cihaz Geldi! 🔧', sekme: 'panel' },
  musteriler: { baslik: 'Yeni Müşteri Eklendi! 👤', sekme: 'musteriler' },
  cihaz_takibi: { baslik: 'Cihaz Takibine Yeni Cihaz Eklendi! 📍', sekme: 'cihaz_takip' },
  fiyat: { baslik: 'Fiyat Tablosuna Cihaz Eklendi! 💰', sekme: 'fiyat_tablosu' },
  siparis: { baslik: 'Yeni Sipariş Geldi! 📦', sekme: 'siparisler' },
  onay: { baslik: 'Onay Bekleyen İş Var! ⏳', sekme: 'onaylar' },
  dizgi: { baslik: 'EWATT Dizgi Atölyesi — Yeni Talimat 🧩', sekme: 'dizgi' },
};

let originCache: { at: number; status: string } = { at: 0, status: '' };

/**
 * App ayarındaki web origin'ini doğrular. Farklıysa önce PATCH, desteklenmiyorsa
 * PUT ile güncellenir. Organization API anahtarı yoksa REST anahtarı ile
 * best-effort denenir; başarısız olsa bile bildirim gönderimi engellenmez.
 */
async function ensureWebOrigin(): Promise<string> {
  if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_API_KEY) return 'yapılandırılmadı';
  if (originCache.status && Date.now() - originCache.at < 10 * 60 * 1000) {
    return originCache.status;
  }

  let status = 'doğrulandı';
  try {
    const view = await fetch(`${APP_URL}?view=config`, {
      headers: { Authorization: `Key ${ONESIGNAL_REST_API_KEY}` },
    });
    if (view.ok) {
      const app = (await view.json()) as Record<string, any>;
      if (String(app?.chrome_web_origin || '') === CANLI_SITE_URL) {
        originCache = { at: Date.now(), status };
        return status;
      }
    }
  } catch {
    // App görüntülenemedi; güncellemeyi yine de dene.
  }

  // Yalnızca hedef alanı göndeririz; diğer App ayarlarının üzerine yazılmaz.
  const body: Record<string, string> = {
    chrome_web_origin: CANLI_SITE_URL,
  };
  if (ONESIGNAL_ORGANIZATION_ID) body.organization_id = ONESIGNAL_ORGANIZATION_ID;
  const authorization = ONESIGNAL_ORGANIZATION_API_KEY
    ? `Bearer ${ONESIGNAL_ORGANIZATION_API_KEY}`
    : `Key ${ONESIGNAL_REST_API_KEY}`;

  try {
    let updated = await fetch(APP_URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(body),
    });
    if (!updated.ok && [400, 403, 404, 405].includes(updated.status)) {
      updated = await fetch(APP_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body: JSON.stringify(body),
      });
    }
    status = updated.ok ? 'güncellendi' : `güncellenemedi (HTTP ${updated.status})`;
    if (!updated.ok) {
      console.warn('[OneSignal] chrome_web_origin güncellenemedi:', updated.status);
    }
  } catch (error) {
    status = 'güncellenemedi (ağ hatası)';
    console.warn('[OneSignal] App ayarı güncellenemedi:', error instanceof Error ? error.message : 'ağ hatası');
  }

  originCache = { at: Date.now(), status };
  return status;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Sadece POST kabul edilir' });
  }
  if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_API_KEY) {
    return json(res, 503, {
      ok: false,
      error: 'OneSignal yapılandırılmamış. ONESIGNAL_APP_ID ve ONESIGNAL_REST_API_KEY tanımlanmalı.',
    });
  }

  const token = getBearerToken(req);
  if (!token) return json(res, 401, { ok: false, error: 'Giriş gerekli' });
  const user = await verifyToken(token);
  if (!user) return json(res, 401, { ok: false, error: 'Geçersiz oturum' });
  if (!(await isApproved(user.id, user.token))) {
    return json(res, 403, { ok: false, error: 'Onaylanmamış hesap' });
  }

  const payload = await readBody(req);
  const tip = String(payload.tip || '').trim();
  if (!BILDIRIM_TIPLERI[tip]) return json(res, 400, { ok: false, error: 'Geçersiz bildirim tipi' });

  const test = payload.test === true || String(payload.test) === 'true';
  const detay = String(payload.detay || payload.message || '').trim();
  if (!detay && !test) return json(res, 400, { ok: false, error: 'Detay gerekli' });

  const { baslik, sekme } = BILDIRIM_TIPLERI[tip];
  const title = test ? 'EWATT Test Bildirimi' : String(payload.title || baslik).slice(0, 120);
  const message = (detay || `Bildirim sistemi testi · ${new Date().toLocaleString('tr-TR')}`).slice(0, 500);
  const dizgiBildirimi = tip === 'dizgi' || payload.category === 'dizgi';

  // Onaylı kullanıcılar + rol hedeflemesi. İşlemi yapanın kendi cihazı
  // dışlanır; test isteğinde kullanıcı kendi cihazını görmek ister.
  const filters: Array<Record<string, string>> = [
    { field: 'tag', key: 'approved', relation: '=', value: 'true' },
    { field: 'tag', key: 'role', relation: dizgiBildirimi ? '=' : '!=', value: 'dizgi' },
  ];
  if (!test) {
    filters.push({ field: 'tag', key: 'user_id', relation: '!=', value: user.id });
  }

  const origin = await ensureWebOrigin();
  const oneSignalPayload = {
    app_id: ONESIGNAL_APP_ID,
    // OneSignal v16: included_segments ve filters aynı istekte kullanılamaz.
    // Hedefleme yalnızca filters ile yapılır (mixing validation error verir).
    filters,
    headings: { en: title, tr: title },
    contents: { en: message, tr: message },
    // Web bildirimine tıklanınca her zaman canlı uygulama açılır.
    web_url: CANLI_SITE_URL,
    app_url: CANLI_SITE_URL,
    chrome_web_icon: ICON_URL,
    chrome_web_badge: ICON_URL,
    firefox_icon: ICON_URL,
    priority: 10,
    ttl: 259200,
    // Web'de OS varsayılan sesi çalar; ses/titreşim tercihi data ile
    // istemciye de iletilir (foregroundWillDisplay).
    android_sound: 'default',
    ios_sound: 'default',
    adm_sound: 'default',
    web_push_topic: `ewatt-${tip}-${Date.now()}`,
    data: {
      source: 'ewatt',
      tip,
      category: dizgiBildirimi ? 'dizgi' : 'genel',
      tab: sekme,
      sound: 'default',
      vibration: [200, 100, 200],
      actorId: user.id,
    },
  };

  try {
    const response = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${ONESIGNAL_REST_API_KEY}`,
      },
      body: JSON.stringify(oneSignalPayload),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, any>;
    if (!response.ok) {
      console.warn('[OneSignal] Gönderim hatası:', response.status);
      return json(res, 502, {
        ok: false,
        error: 'OneSignal gönderim hatası.',
        detail: data?.errors || data,
        origin,
      });
    }
    if (Array.isArray(data?.errors) && data.errors.length > 0) {
      return json(res, 502, { ok: false, error: String(data.errors[0]), origin });
    }
    const recipients = typeof data?.recipients === 'number' ? data.recipients : undefined;
    return json(res, 200, {
      ok: true,
      id: data?.id ?? null,
      recipients,
      origin,
      web_url: CANLI_SITE_URL,
    });
  } catch (error) {
    console.warn('[OneSignal] İstek başarısız:', error instanceof Error ? error.message : 'ağ hatası');
    return json(res, 502, { ok: false, error: 'OneSignal isteği başarısız.' });
  }
}

/** Ortam bilgisi için isteğe bağlı tanıma (Vercel bunu rota olarak yayınlamaz). */
export const config = { runtime: 'nodejs' };
