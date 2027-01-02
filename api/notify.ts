/**
 * OneSignal push gönderim ucu (Vercel Function).
 *
 * - Yalnızca giriş yapmış VE onaylanmış kullanıcı bildirim gönderebilir.
 * - REST API anahtarı process.env içinde kalır; istemciye hiç gönderilmez.
 * - `category === 'dizgi'` ise hedef birim etiketine göre gönderilir:
 *   `target = smd | dip` → ilgili atölye (+ eski genel `dizgi`),
 *   `target = kk` → Montaj Ekibi + Müdür/Yönetici. Hedef yoksa eski davranış
 *   (`role = dizgi`) korunur.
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
} from '../lib/vercelApi.js';

const ALLOWED_ORIGINS = new Set([
  CANLI_SITE_URL,
  'https://ewattmontaj-del.github.io',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://127.0.0.1',
  'https://127.0.0.1',
]);

function corsOrigin(req: VercelRequest): string {
  const raw = (req.headers?.origin || req.headers?.Origin) as string | undefined;
  const origin = String(raw || '').trim();
  if (!origin) return '';
  if (origin === 'null') return '*';
  let normalized = origin;
  try {
    const u = new URL(origin);
    normalized = `${u.protocol}//${u.host}`;
  } catch {
    return '';
  }
  if (ALLOWED_ORIGINS.has(normalized)) return origin;
  try {
    const host = new URL(origin).hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === 'ewattmontaj-del.github.io') return origin;
    const canliHost = new URL(CANLI_SITE_URL).hostname;
    if (host === canliHost) return origin;
  } catch {
    return '';
  }
  return '';
}

function applyCors(req: VercelRequest, res: VercelResponse): void {
  const origin = corsOrigin(req);
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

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
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    return res.status(204).json({ ok: true });
  }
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
  const hamHedef = String(payload.target || payload.hedef || '').trim().toLowerCase();
  const hedef: '' | 'smd' | 'dip' | 'kk' =
    hamHedef === 'smd' || hamHedef === 'dip' || hamHedef === 'kk' ? hamHedef : '';

  // İstemci (Test Bildirimi butonu) bu cihazın OneSignal Subscription ID'sini
  // gönderir. Geçerliyse filtre yerine doğrudan bu abonelik hedeflenir; bu,
  // "All included players are not subscribed" hatasını önler.
  const requestedSubscriptionId = String(
    payload.subscription_id || payload.subscriptionId || ''
  ).trim();
  const subscriptionId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    requestedSubscriptionId
  )
    ? requestedSubscriptionId
    : '';

  // Onaylı kullanıcılar + rol hedeflemesi. İşlemi yapanın kendi cihazı
  // dışlanır; test isteğinde kullanıcı kendi cihazını görmek ister.
  // OneSignal filtreleri düz (parantezsiz) değerlendirildiği için her hedef
  // tek bir eşleşme koşuluyla kurulur; istemci `birim` / `kk` etiketlerini
  // girişte yazar.
  const filters: Array<Record<string, string>> = [
    { field: 'tag', key: 'approved', relation: '=', value: 'true' },
  ];
  if (hedef === 'smd' || hedef === 'dip') {
    // Yalnız ilgili atölye. Eski genel `dizgi` hesabı cihaz etiketinde
    // `smd` / `dip` akış etiketlerinin ikisini de taşır.
    filters.push({ field: 'tag', key: hedef, relation: '=', value: 'true' });
  } else if (hedef === 'kk') {
    // Kalite kontrol beklemesi yalnız Montaj Ekibi + Müdür/Yönetici'ye gider.
    filters.push({ field: 'tag', key: 'kk', relation: '=', value: 'true' });
  } else {
    filters.push({
      field: 'tag',
      key: 'role',
      relation: dizgiBildirimi ? '=' : '!=',
      value: 'dizgi',
    });
  }
  if (!test) {
    filters.push({ field: 'tag', key: 'user_id', relation: '!=', value: user.id });
  }

  // OneSignal kuralı: her istekte TEK hedefleme yöntemi kullanılır
  // (filters / included_segments / include_subscription_ids birlikte olamaz).
  let targeting: Record<string, unknown>;
  let targetingMode: 'subscription' | 'segment' | 'filters';
  if (test && subscriptionId) {
    targeting = { include_subscription_ids: [subscriptionId] };
    targetingMode = 'subscription';
  } else if (test) {
    // Cihaz kimliği yoksa yalnızca gerçekten abone (subscribed) cihazlara git;
    // "Total Subscriptions" abone olmayan kayıtları da kapsadığı için kullanılmaz.
    targeting = { included_segments: ['Subscribed Users'], target_channel: 'push' };
    targetingMode = 'segment';
  } else {
    targeting = { filters };
    targetingMode = 'filters';
  }

  const origin = await ensureWebOrigin();

  const basePayload: Record<string, unknown> = {
    app_id: ONESIGNAL_APP_ID,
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
    web_push_topic: `ewatt-${tip}-${Date.now()}`,
    // Hem Web Push hem Android (FCM) native push abonelerine gonder.
    target_channel: 'push',
    // Web'de OS varsayılan sesi çalar; ses/titreşim tercihi data ile
    // istemciye de iletilir (foregroundWillDisplay).
    android_sound: 'default',
    ios_sound: 'default',
    adm_sound: 'default',
    data: {
      source: 'ewatt',
      tip,
      category: dizgiBildirimi ? 'dizgi' : 'genel',
      target: hedef || null,
      tab: sekme,
      sound: 'default',
      vibration: [200, 100, 200],
      actorId: user.id,
    },
  };

  const sendNotification = async (
    body: Record<string, unknown>
  ): Promise<{ response: Response; data: Record<string, any> }> => {
    const response = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${ONESIGNAL_REST_API_KEY}`,
      },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, any>;
    return { response, data };
  };

  const errorList = (data: Record<string, any> | null | undefined): string[] =>
    Array.isArray(data?.errors) ? data.errors.map((e: unknown) => String(e)) : [];
  const isNotSubscribed = (errors: string[]): boolean =>
    errors.some((e) => /not subscribed|no subscribed|abone değil/i.test(e));

  try {
    let { response, data } = await sendNotification({ ...basePayload, ...targeting });
    let errors = errorList(data);

    // Test isteğinde hedef cihaz abone değilse (veya filtre eşleşen abone
    // yoksa) tek seferlik olarak yalnızca gerçekten abone cihazlara
    // ("Subscribed Users") yedek gönderim yapılır. Hedefleme yöntemleri
    // aynı istekte karıştırılmaz; filters ve segment ayrı isteklerdir.
    if (test && isNotSubscribed(errors) && targetingMode !== 'segment') {
      console.warn('[OneSignal] Hedef abone değil; aktif abonelere yedek gönderim deneniyor.');
      const retry = await sendNotification({
        ...basePayload,
        included_segments: ['Subscribed Users'],
        target_channel: 'push',
      });
      if (retry.response.ok && errorList(retry.data).length === 0) {
        response = retry.response;
        data = retry.data;
        errors = [];
        targetingMode = 'segment';
      }
    }

    if (!response.ok || errors.length > 0) {
      const first = errors[0] || 'OneSignal gönderim hatası.';
      console.warn('[OneSignal] Gönderim hatası:', response.status, first);
      return json(res, 502, {
        ok: false,
        error: isNotSubscribed(errors)
          ? 'Hedef cihaz OneSignal tarafında abone değil (opt-in kapalı). Bildirim iznini açıp tekrar deneyin.'
          : first,
        detail: errors.length ? errors : data,
        origin,
        targeting: targetingMode,
      });
    }

    const recipients = typeof data?.recipients === 'number' ? data.recipients : undefined;
    return json(res, 200, {
      ok: true,
      id: data?.id ?? null,
      recipients,
      origin,
      targeting: targetingMode,
      web_url: CANLI_SITE_URL,
      ...(test && targetingMode === 'segment'
        ? { notice: 'Bu cihazın abonelik kimliği alınamadı; test yalnızca aktif abonelere gönderildi.' }
        : {}),
    });
  } catch (error) {
    console.warn('[OneSignal] İstek başarısız:', error instanceof Error ? error.message : 'ağ hatası');
    return json(res, 502, { ok: false, error: 'OneSignal isteği başarısız.', origin });
  }
}
