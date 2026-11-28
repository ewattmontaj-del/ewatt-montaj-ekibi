/**
 * Web Push bildirim Fonksiyonu — yalnızca bildirim gönderir.
 *
 * VAPID anahtarları ortam değişkenlerinden okunur; özel anahtar istemciye
 * gönderilmez. POST isteğindeki Supabase oturum token'ı doğrulanır; token
 * yoksa/ geçersizse abonelik sorgusu yapılmaz. Abonelikler `push_subscriptions`
 * tablosundan okunur, tüm cihazlara gönderim yapılır ve 410/404 dönen ölü
 * kayıtlar silinir. Hata durumunda yalnızca durum kodu loglanır;
 * endpoint/anahtar yazdırılmaz.
 */
import * as webpushModule from 'web-push';
const webpush = webpushModule.default ?? webpushModule;
import { createClient } from '@supabase/supabase-js';

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';

// Yalnızca ortam değişkenleri; kodda sabit adres/anahtar fallback'i yok.
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (PUBLIC_KEY && PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:ewatt@localhost', PUBLIC_KEY, PRIVATE_KEY);
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

export async function handler(event) {
  // Açık anahtar herkese açıktır; istemci abonelik için bunu kullanır.
  if (event.httpMethod === 'GET') {
    return json(200, { publicKey: PUBLIC_KEY });
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { ok: false, error: 'Sadece GET ve POST kabul edilir' });
  }

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('push 500: eksik ortam değişkeni SUPABASE_URL, SUPABASE_ANON_KEY');
    return json(500, {
      ok: false,
      error: 'Eksik ortam değişkeni: SUPABASE_URL ve SUPABASE_ANON_KEY tanımlanmalı.',
    });
  }

  // Yalnızca giriş yapmış kullanıcılar push isteği gönderebilir.
  // Bu dosya Netlify Functions v1 handler olduğu için yanıtlar `json(...)` ile döner.
  const headers = event.headers || {};
  const authHeader = String(headers.authorization || headers.Authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    console.error('push 401: oturum doğrulanamadı');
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
      console.error('push 401: oturum doğrulanamadı');
      return json(401, { ok: false, error: 'unauthorized' });
    }

    const authData = (await r.json()) || {};
    const userId = authData?.user?.id || authData?.id;
    if (!userId) {
      console.error('push 401: oturum doğrulanamadı');
      return json(401, { ok: false, error: 'unauthorized' });
    }

    const profileClient = process.env.SUPABASE_SERVICE_ROLE_KEY
      ? createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
    const { data: profile } = await profileClient
      .from('profiles')
      .select('approval_status')
      .eq('id', userId)
      .maybeSingle();
    if (!profile || profile.approval_status !== 'approved') {
      console.error('push 403: onaylanmamış hesap');
      return json(403, { ok: false, error: 'forbidden' });
    }
  } catch {
    console.error('push 401: oturum doğrulanamadı');
    return json(401, { ok: false, error: 'unauthorized' });
  }

  // Abonelik okuma/silme service_role varsa onunla, yoksa onaylı kullanıcı
  // token'ıyla yapılır. Anon, RLS nedeniyle kayıt göremez.
  const dataClient = SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });

  if (!PUBLIC_KEY || !PRIVATE_KEY) {
    return json(200, {
      ok: true,
      skipped: true,
      reason: 'VAPID anahtarları tanımlı değil; tarayıcı bildirimi uygulama içinde gösterildi.',
    });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { ok: false, error: 'Geçersiz istek gövdesi' });
  }

  const title = String(payload.title || 'EWatt').slice(0, 120);
  const body = String(payload.body || '').slice(0, 300);
  const dizgiBildirimi = payload.category === 'dizgi';
  const url = dizgiBildirimi ? '/?tab=dizgi' : '/';

  let rows = [];
  try {
    // `select('*')` kullanıldı: role kolonu henüz migrate edilmemiş olsa bile
    // abonelik okuma başarısız olmaz (eski kayıtlar "dizgi dışı" sayılır).
    const { data, error } = await dataClient
      .from('push_subscriptions')
      .select('*');
    if (error) throw error;
    const tumAbonelikler = data || [];
    rows = dizgiBildirimi
      ? tumAbonelikler.filter((row) => row.role === 'dizgi')
      : tumAbonelikler.filter((row) => row.role !== 'dizgi');
  } catch (err) {
    console.error('Push abonelikleri okunamadı:', err?.code || err?.name || 'bilinmeyen hata');
    return json(200, { ok: true, skipped: true, reason: 'Abonelik tablosu okunamadı.' });
  }

  if (rows.length === 0) {
    return json(200, { ok: true, skipped: true, reason: 'Kayıtlı abonelik yok.' });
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
    } catch (err) {
      failed += 1;
      if (err?.statusCode === 410 || err?.statusCode === 404) deadIds.push(row.id);
      console.error('Web Push gönderim hatası:', err?.statusCode || err?.name || 'bilinmeyen hata');
    }
  }

  if (deadIds.length) {
    try {
      const { error } = await dataClient.from('push_subscriptions').delete().in('id', deadIds);
      if (error) console.error('Ölü push abonelikleri silinemedi:', error.code || 'bilinmeyen hata');
    } catch (err) {
      console.error('Ölü push abonelikleri silinemedi:', err?.code || 'bilinmeyen hata');
    }
  }

  return json(200, { ok: true, sent, failed, removed: deadIds.length });
}
