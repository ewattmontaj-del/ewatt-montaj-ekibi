/**
 * Telegram Bot API köprüsü — Vercel Function.
 *
 * Tüm bildirimler tek formatta gönderilir: emoji + başlık + detay + işlem
 * yapan kişi + tarih/saat. Uygulama içi olaylar `tip: "genel"` ile gelir ve
 * Supabase oturum token'ı ile doğrulanır. Bot token, sohbet kimliği ve
 * Supabase anahtarları yalnızca ortam değişkenlerinden okunur; kodda, logda
 * veya yanıtta görünmez. Honeypot doluysa sessizce 200 dönülür.
 */
const TELEGRAM_API = 'https://api.telegram.org';
const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';
const MAX_LEN = 500;

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = String(process.env.SUPABASE_ANON_KEY || '').trim();

function corsOrigin(req) {
  const origin = header(req, 'origin').trim();
  if (!origin) return '';
  return isAllowedOrigin(req) ? origin : '';
}

function applyCors(req, res) {
  const origin = corsOrigin(req);
  if (origin && origin !== 'null') {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else if (origin === 'null') {
    // Electron/sandboxed file contexts
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function json(res, statusCode, body) {
  return res.status(statusCode).json(body);
}

function clean(value) {
  return String(value ?? '').trim().slice(0, MAX_LEN);
}

function header(req, name) {
  const headers = req.headers || {};
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? String(value[0] || '') : value ? String(value) : '';
}

/** Vercel istek gövdesini JSON veya form-urlencoded olarak okur. */
function parseBody(req) {
  const raw = req.body;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;

  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) return {};

  const contentType = header(req, 'content-type').toLowerCase();
  if (contentType.includes('json') || text.trimStart().startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return null;
    }
  }

  const fields = {};
  for (const [key, value] of new URLSearchParams(text)) fields[key] = value;
  return fields;
}

function pick(payload, aliases) {
  for (const key of aliases) {
    const value = clean(payload[key]);
    if (value) return value;
  }
  return '';
}

const ALLOWED_ORIGINS = new Set([
  CANLI_SITE_URL,
  'https://ewattmontaj-del.github.io',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://127.0.0.1',
  'https://127.0.0.1',
]);

function normalizeOrigin(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return `${url.protocol}//${url.host}`;
  } catch {
    return raw;
  }
}

function isAllowedOrigin(req) {
  const origin = header(req, 'origin').trim();
  // Aynı kökenli bazı istemciler POST'ta Origin göndermez. Montaj formu
  // honeypot ile, genel bildirimler oturum doğrulamasıyla korunur.
  if (!origin) return true;
  if (origin === 'null') return true; // Electron file:// / sandboxed contexts

  let host;
  let normalized;
  try {
    const url = new URL(origin);
    host = url.hostname;
    normalized = `${url.protocol}//${url.host}`;
  } catch {
    return false;
  }

  if (ALLOWED_ORIGINS.has(normalized)) return true;

  const allowedHosts = new Set([new URL(CANLI_SITE_URL).hostname, 'ewattmontaj-del.github.io']);
  for (const key of ['URL', 'DEPLOY_PRIME_URL', 'VERCEL_URL']) {
    const value = String(process.env[key] || '').trim();
    if (!value) continue;
    try {
      const address = value.startsWith('http') ? value : `https://${value}`;
      allowedHosts.add(new URL(address).hostname);
    } catch {
      // Geçersiz dağıtım adresi yok sayılır.
    }
  }
  if (host === 'localhost' || host === '127.0.0.1') return true;
  return allowedHosts.has(host);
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

/** Genel bildirimler için Supabase oturum + onay kontrolü. */
async function authorizeGeneral(req, res) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    const missing = [
      !SUPABASE_URL && 'SUPABASE_URL',
      !SUPABASE_ANON_KEY && 'SUPABASE_ANON_KEY',
    ].filter(Boolean).join(', ');
    console.error('telegram-notify 500: eksik ortam değişkeni:', missing);
    return json(res, 500, { ok: false, error: `Eksik ortam değişkeni: ${missing}` });
  }

  const token = header(req, 'authorization').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    console.error('telegram-notify 401: oturum doğrulanamadı');
    return json(res, 401, { ok: false, error: 'unauthorized' });
  }

  try {
    const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userResponse.ok) {
      console.error('telegram-notify 401: oturum doğrulanamadı');
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    const authData = (await userResponse.json()) || {};
    const userId = authData?.user?.id || authData?.id;
    if (!userId) {
      console.error('telegram-notify 401: oturum doğrulanamadı');
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    const profileResponse = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=approval_status`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const profiles = profileResponse.ok ? await profileResponse.json() : [];
    if (!Array.isArray(profiles) || profiles[0]?.approval_status !== 'approved') {
      console.error('telegram-notify 403: onaylanmamış hesap');
      return json(res, 403, { ok: false, error: 'forbidden' });
    }
  } catch {
    console.error('telegram-notify 401: oturum doğrulanamadı');
    return json(res, 401, { ok: false, error: 'unauthorized' });
  }
  return null;
}

export default async function handler(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Sadece POST kabul edilir' });
  }

  if (!isAllowedOrigin(req)) {
    console.error('telegram-notify 403: origin doğrulanamadı');
    return json(res, 403, { ok: false, error: 'Origin doğrulanamadı' });
  }

  const payload = parseBody(req);
  if (!payload) {
    return json(res, 400, { ok: false, error: 'Geçersiz istek gövdesi' });
  }

  // Gizli honeypot doluysa bot sayılır: başarılı yanıt, ama Telegram yok.
  if (pick(payload, ['website', 'Website', 'website_url'])) {
    return json(res, 200, { ok: true });
  }

  const general = isGeneral(payload);
  if (general) {
    const authError = await authorizeGeneral(req, res);
    if (authError) return authError;
  }

  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) {
    const missing = [
      !token && 'TELEGRAM_BOT_TOKEN',
      !chatId && 'TELEGRAM_CHAT_ID',
    ].filter(Boolean).join(', ');
    console.error('telegram-notify 500: eksik ortam değişkeni:', missing);
    return json(res, 500, { ok: false, error: `Eksik ortam değişkeni: ${missing}` });
  }

  const ad = pick(payload, [
    'ad', 'Ad', 'name', 'Name', 'fullName', 'full_name',
    'customerName', 'customer_name', 'ad_soyad', 'adSoyad',
  ]);
  const telefon = pick(payload, [
    'telefon', 'Telefon', 'phone', 'Phone', 'customerPhone', 'customer_phone', 'tel',
  ]);
  const adres = pick(payload, [
    'adres', 'Adres', 'address', 'Address', 'customerAddress', 'customer_address',
    'ilce', 'ilçe', 'Ilce',
  ]);
  const mesaj = pick(payload, [
    'mesaj', 'Mesaj', 'message', 'Message', 'notes', 'not', 'Not', 'aciklama',
  ]);

  if (!general && (!ad || !telefon)) {
    return json(res, 400, { ok: false, error: 'ad ve telefon alanları zorunludur' });
  }

  const baslik = general
    ? pick(payload, ['baslik', 'ad', 'title']) || 'EWatt Bildirimi'
    : 'Yeni Montaj Talebi';
  const detay = general
    ? pick(payload, ['mesaj', 'body', 'metin']) || '-'
    : [
        `Ad: ${ad}`,
        `Telefon: ${telefon}`,
        `Adres / İlçe: ${adres || '-'}`,
        `Mesaj: ${mesaj || '-'}`,
      ].join(' · ');
  const actor = pick(payload, ['actor', 'full_name', 'adSoyad']) || (general ? '' : ad);
  const tarih = new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
  const text = [
    `🔔 ${baslik}`,
    `📋 ${detay}`,
    `👤 ${actor || '-'}`,
    `🕐 ${tarih}`,
  ].join('\n');

  const secrets = [token, chatId];
  let tgResponse;
  try {
    tgResponse = await fetch(`${TELEGRAM_API}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch (error) {
    console.warn(
      'Telegram isteği başarısız:',
      redact(error?.message || error?.name || 'bilinmeyen hata', secrets)
    );
    return json(res, 502, { ok: false, error: 'Telegram isteği başarısız' });
  }

  const tgBody = await tgResponse.json().catch(() => ({}));
  if (!tgResponse.ok || tgBody.ok === false) {
    console.warn(
      'Telegram yanıtı başarısız:',
      tgResponse.status,
      redact(tgBody.description || tgResponse.statusText || 'bilinmeyen hata', secrets)
    );
    return json(res, 502, { ok: false, error: 'Telegram yanıtı başarısız' });
  }

  return json(res, 200, { ok: true });
}

export const config = { runtime: 'nodejs' };
