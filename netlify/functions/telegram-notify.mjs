/**
 * Telegram Bot API köprüsü.
 *
 * Varsayılan akış iletişim / montaj talebidir ve herkese açıktır. Gövdeye
 * `tip: "genel"` eklenirse uygulama içi bildirim metni gönderilir ve istek
 * Supabase oturum token'ı ile doğrulanır. Bot token, sohbet kimliği ve Supabase
 * anahtarları yalnızca ortam değişkenlerinden okunur; kodda, logda veya yanıtta
 * görünmez. Honeypot doluysa sessizce 200 dönülür, Telegram'a iletilmez.
 */
const TELEGRAM_API = 'https://api.telegram.org';
const CANLI_SITE_URL = 'https://ewatt-montaj-ekibi.vercel.app';
const MAX_LEN = 500;

// Yalnızca genel bildirimlerin oturum doğrulamasında kullanılır.
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

function clean(value) {
  return String(value ?? '').trim().slice(0, MAX_LEN);
}

function parseBody(event) {
  const raw = event.isBase64Encoded && event.body
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : String(event.body || '');
  const contentType = String(
    event.headers?.['content-type'] || event.headers?.['Content-Type'] || ''
  ).toLowerCase();

  if (contentType.includes('application/json') || raw.trimStart().startsWith('{')) {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  }

  const fields = {};
  for (const [key, value] of new URLSearchParams(raw)) fields[key] = value;
  return fields;
}

function pick(payload, aliases) {
  for (const key of aliases) {
    const value = clean(payload[key]);
    if (value) return value;
  }
  return '';
}

function isAllowedOrigin(event) {
  const origin = String(event.headers?.origin || event.headers?.Origin || '').trim();
  if (!origin) return false;

  let host;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }

  const allowed = new Set([new URL(CANLI_SITE_URL).hostname]);
  for (const key of ['URL', 'DEPLOY_PRIME_URL']) {
    const value = process.env[key];
    if (!value) continue;
    try {
      allowed.add(new URL(value).hostname);
    } catch {
      // Geçersiz Netlify URL'i yok sayılır.
    }
  }
  if (host === 'localhost' || host === '127.0.0.1') return true;
  return allowed.has(host);
}

function redact(text, secrets) {
  let out = String(text ?? '');
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join('[REDACTED]');
  }
  return out.slice(0, 300);
}

function isGeneral(payload) {
  return pick(payload, ['tip', 'type']).toLowerCase() === 'genel';
}

/** Genel bildirimler için Supabase oturum doğrulaması. Hata yanıtı veya null. */
async function authorizeGeneral(event) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    const missing = [
      !SUPABASE_URL && 'SUPABASE_URL',
      !SUPABASE_ANON_KEY && 'SUPABASE_ANON_KEY',
    ].filter(Boolean).join(', ');
    console.error('telegram-notify 500: eksik ortam değişkeni:', missing);
    return json(500, { ok: false, error: `Eksik ortam değişkeni: ${missing}` });
  }

  const headers = event.headers || {};
  const authHeader = String(headers.authorization || headers.Authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    console.error('telegram-notify 401: oturum doğrulanamadı');
    return json(401, { ok: false, error: 'unauthorized' });
  }

  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!r.ok) {
      console.error('telegram-notify 401: oturum doğrulanamadı');
      return json(401, { ok: false, error: 'unauthorized' });
    }

    const authData = (await r.json()) || {};
    const userId = authData?.user?.id || authData?.id;
    if (!userId) {
      console.error('telegram-notify 401: oturum doğrulanamadı');
      return json(401, { ok: false, error: 'unauthorized' });
    }

    const profileRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=approval_status`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const profiles = profileRes.ok ? await profileRes.json() : [];
    if (!Array.isArray(profiles) || profiles[0]?.approval_status !== 'approved') {
      console.error('telegram-notify 403: onaylanmamış hesap');
      return json(403, { ok: false, error: 'forbidden' });
    }
  } catch {
    console.error('telegram-notify 401: oturum doğrulanamadı');
    return json(401, { ok: false, error: 'unauthorized' });
  }
  return null;
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json(405, { ok: false, error: 'Sadece POST kabul edilir' });
  }

  // Aynı domain dışından gelen istekler reddedilir (tarayıcı Origin başlığı).
  if (!isAllowedOrigin(event)) {
    console.error('telegram-notify 403: origin doğrulanamadı');
    return json(403, { ok: false, error: 'Origin doğrulanamadı' });
  }

  let payload;
  try {
    payload = parseBody(event);
  } catch {
    return json(400, { ok: false, error: 'Geçersiz istek gövdesi' });
  }

  // Gizli honeypot doluysa bot sayılır: başarılı yanıt, ama Telegram yok.
  if (pick(payload, ['website', 'Website', 'website_url'])) {
    return json(200, { ok: true });
  }

  // Montaj formu herkese açık kalır; genel bildirimler oturum ister.
  const general = isGeneral(payload);
  if (general) {
    const authError = await authorizeGeneral(event);
    if (authError) return authError;
  }

  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  const chatId = process.env.TELEGRAM_CHAT_ID || '';
  if (!token || !chatId) {
    const missing = [
      !token && 'TELEGRAM_BOT_TOKEN',
      !chatId && 'TELEGRAM_CHAT_ID',
    ].filter(Boolean).join(', ');
    console.error('telegram-notify 500: eksik ortam değişkeni:', missing);
    return json(500, { ok: false, error: `Eksik ortam değişkeni: ${missing}` });
  }

  const ad = pick(payload, [
    'ad', 'Ad', 'name', 'Name', 'fullName', 'full_name',
    'customerName', 'customer_name', 'ad_soyad', 'adSoyad',
  ]);
  const telefon = pick(payload, [
    'telefon', 'Telefon', 'phone', 'Phone',
    'customerPhone', 'customer_phone', 'tel',
  ]);
  const adres = pick(payload, [
    'adres', 'Adres', 'address', 'Address',
    'customerAddress', 'customer_address', 'ilce', 'ilçe', 'Ilce',
  ]);
  const mesaj = pick(payload, [
    'mesaj', 'Mesaj', 'message', 'Message', 'notes', 'not', 'Not', 'aciklama',
  ]);

  let text;
  if (general) {
    // Uygulama içi bildirim: başlık + gövde, ad/telefon zorunluluğu yok.
    const baslik = pick(payload, ['baslik', 'ad', 'title']) || 'EWatt Bildirimi';
    const metin = pick(payload, ['mesaj', 'body', 'metin']);
    text = [baslik, metin].filter(Boolean).join('\n');
  } else {
    if (!ad || !telefon) {
      return json(400, { ok: false, error: 'ad ve telefon alanları zorunludur' });
    }
    text = [
      '🔔 YENİ MONTAJ TALEBİ',
      `👤 Ad: ${ad}`,
      `📞 Telefon: ${telefon}`,
      `📍 Adres / İlçe: ${adres || '-'}`,
      `📝 Mesaj: ${mesaj || '-'}`,
    ].join('\n');
  }

  const secrets = [token, chatId];
  let tgResponse;
  try {
    tgResponse = await fetch(`${TELEGRAM_API}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch (err) {
    console.warn(
      'Telegram isteği başarısız:',
      redact(err?.message || err?.name || 'bilinmeyen hata', secrets)
    );
    return json(502, { ok: false, error: 'Telegram isteği başarısız' });
  }

  let tgBody = {};
  try {
    tgBody = await tgResponse.json();
  } catch {
    tgBody = {};
  }

  if (!tgResponse.ok || tgBody.ok === false) {
    const description = redact(
      tgBody.description || tgResponse.statusText || 'bilinmeyen hata',
      secrets
    );
    console.warn('Telegram yanıtı başarısız:', tgResponse.status, description);
    return json(502, { ok: false, error: 'Telegram yanıtı başarısız' });
  }

  return json(200, { ok: true });
}
