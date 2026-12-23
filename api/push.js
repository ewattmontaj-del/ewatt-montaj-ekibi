/**
 * Web Push (VAPID) uç noktası — Vercel Function.
 *
 * VAPID anahtarları ortam değişkenlerinden okunur; özel anahtar istemciye
 * gönderilmez. POST isteğindeki Supabase oturum token'ı doğrulanır; token
 * yoksa/geçersizse abonelik sorgusu yapılmaz. Abonelikler `push_subscriptions`
 * tablosundan okunur, uygun cihazlara gönderim yapılır ve 410/404 dönen ölü
 * kayıtlar silinir. Hata durumunda yalnızca durum kodu loglanır;
 * endpoint/anahtar yazdırılmaz.
 */
import * as webpushModule from 'web-push';
import { createClient } from '@supabase/supabase-js';

const webpush = webpushModule.default ?? webpushModule;

const PUBLIC_KEY = String(process.env.VAPID_PUBLIC_KEY || '').trim();
const PRIVATE_KEY = String(process.env.VAPID_PRIVATE_KEY || '').trim();
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = String(process.env.SUPABASE_ANON_KEY || '').trim();
// İsteğe bağlı: varsa abonelik okuma/silme service_role ile yapılır.
const SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (PUBLIC_KEY && PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:ewatt@localhost', PUBLIC_KEY, PRIVATE_KEY);
}

const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';
const ALLOWED_ORIGINS = new Set([
  CANLI_SITE_URL,
  'https://ewattmontaj-del.github.io',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://127.0.0.1',
  'https://127.0.0.1',
]);

function json(res, statusCode, body) {
  return res.status(statusCode).json(body);
}

function header(req, name) {
  const headers = req.headers || {};
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? String(value[0] || '') : value ? String(value) : '';
}

function applyCors(req, res) {
  const origin = header(req, 'origin').trim();
  if (origin) {
    let allowed = false;
    if (origin === 'null') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      allowed = true;
    } else {
      try {
        const u = new URL(origin);
        const normalized = `${u.protocol}//${u.host}`;
        const host = u.hostname;
        allowed =
          ALLOWED_ORIGINS.has(normalized) ||
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === 'ewattmontaj-del.github.io' ||
          host === new URL(CANLI_SITE_URL).hostname;
      } catch {
        allowed = false;
      }
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/** Vercel gövdesi JSON nesnesi veya JSON metni olabilir. */
function parseBody(req) {
  const raw = req.body;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;

  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return null;
  }
}

function dataClient(token) {
  return SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
}

export default async function handler(req, res) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Açık anahtar herkese açıktır; istemci abonelik için bunu kullanır.
  if (req.method === 'GET') {
    return json(res, 200, { publicKey: PUBLIC_KEY });
  }

  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Sadece GET ve POST kabul edilir' });
  }

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('push 500: eksik ortam değişkeni SUPABASE_URL, SUPABASE_ANON_KEY');
    return json(res, 500, {
      ok: false,
      error: 'Eksik ortam değişkeni: SUPABASE_URL ve SUPABASE_ANON_KEY tanımlanmalı.',
    });
  }

  const token = header(req, 'authorization').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    console.error('push 401: oturum doğrulanamadı');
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
      console.error('push 401: oturum doğrulanamadı');
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    const authData = (await userResponse.json()) || {};
    const userId = authData?.user?.id || authData?.id;
    if (!userId) {
      console.error('push 401: oturum doğrulanamadı');
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    const profileClient = dataClient(token);
    const { data: profile } = await profileClient
      .from('profiles')
      .select('approval_status')
      .eq('id', userId)
      .maybeSingle();
    if (!profile || profile.approval_status !== 'approved') {
      console.error('push 403: onaylanmamış hesap');
      return json(res, 403, { ok: false, error: 'forbidden' });
    }
  } catch {
    console.error('push 401: oturum doğrulanamadı');
    return json(res, 401, { ok: false, error: 'unauthorized' });
  }

  if (!PUBLIC_KEY || !PRIVATE_KEY) {
    return json(res, 200, {
      ok: true,
      skipped: true,
      reason: 'VAPID anahtarları tanımlı değil; tarayıcı bildirimi uygulama içinde gösterildi.',
    });
  }

  const payload = parseBody(req);
  if (!payload) {
    return json(res, 400, { ok: false, error: 'Geçersiz istek gövdesi' });
  }

  const title = String(payload.title || 'EWatt').slice(0, 120);
  const body = String(payload.body || '').slice(0, 300);
  const dizgiBildirimi = payload.category === 'dizgi';
  const url = dizgiBildirimi ? '/?tab=dizgi' : '/';
  const client = dataClient(token);

  let rows = [];
  try {
    // select('*'): role kolonu migrate edilmemiş olsa bile okuma başarılı olur.
    const { data, error } = await client.from('push_subscriptions').select('*');
    if (error) throw error;
    const tumAbonelikler = data || [];
    rows = dizgiBildirimi
      ? tumAbonelikler.filter((row) => row.role === 'dizgi')
      : tumAbonelikler.filter((row) => row.role !== 'dizgi');
  } catch (error) {
    console.error('Push abonelikleri okunamadı:', error?.code || error?.name || 'bilinmeyen hata');
    return json(res, 200, { ok: true, skipped: true, reason: 'Abonelik tablosu okunamadı.' });
  }

  if (rows.length === 0) {
    return json(res, 200, { ok: true, skipped: true, reason: 'Kayıtlı abonelik yok.' });
  }

  const deadIds = [];
  let sent = 0;
  let failed = 0;
  const message = JSON.stringify({ title, body, url });

  for (const row of rows) {
    if (!row.endpoint || !row.p256dh || !row.auth) continue;
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        message,
        { TTL: 3600 }
      );
      sent += 1;
    } catch (error) {
      failed += 1;
      if (error?.statusCode === 410 || error?.statusCode === 404) deadIds.push(row.id);
      console.error('Web Push gönderim hatası:', error?.statusCode || error?.name || 'bilinmeyen hata');
    }
  }

  if (deadIds.length) {
    try {
      const { error } = await client.from('push_subscriptions').delete().in('id', deadIds);
      if (error) console.error('Ölü push abonelikleri silinemedi:', error.code || 'bilinmeyen hata');
    } catch (error) {
      console.error('Ölü push abonelikleri silinemedi:', error?.code || 'bilinmeyen hata');
    }
  }

  return json(res, 200, { ok: true, sent, failed, removed: deadIds.length });
}
