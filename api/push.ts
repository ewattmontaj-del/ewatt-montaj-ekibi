/**
 * Web Push (VAPID) uç noktası — Vercel Function.
 *
 * OneSignal birincil bildirim sağlayıcısıdır; bu uç eski abonelikler ve
 * OneSignal yapılandırılmamış ortamlar için geriye dönük uyumluluk sağlar.
 * GET açık anahtarı döner. POST yalnızca onaylı oturumlardan gelir; rol ve
 * işlemi yapan kullanıcı filtresi OneSignal ile aynıdır. Ölü (410/404)
 * abonelikler silinir; endpoint/anahtar loglara yazılmaz.
 */
import * as webpushModule from 'web-push';
import { createClient } from '@supabase/supabase-js';
import {
  SERVICE_ROLE_KEY,
  VercelRequest,
  VercelResponse,
  isApproved,
  json,
  readBody,
  verifyToken,
} from './_shared';

const webpush = webpushModule.default ?? webpushModule;

const PUBLIC_KEY = String(process.env.VAPID_PUBLIC_KEY || '').trim();
const PRIVATE_KEY = String(process.env.VAPID_PRIVATE_KEY || '').trim();
const SUPABASE_URL =
  String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim() ||
  'https://atnwikbqwhosbsvmgpxg.supabase.co';
const SUPABASE_ANON_KEY =
  String(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim() ||
  'sb_publishable_aTwB-2rV7fcJNccptOsB0g_P_qvtB6f';

if (PUBLIC_KEY && PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:ewatt@localhost', PUBLIC_KEY, PRIVATE_KEY);
}

function dataClient(token: string) {
  return SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
  if (req.method === 'GET') {
    return json(res, 200, { publicKey: PUBLIC_KEY });
  }
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Sadece GET ve POST kabul edilir' });
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return json(res, 500, {
      ok: false,
      error: 'Eksik ortam değişkeni: SUPABASE_URL ve SUPABASE_ANON_KEY tanımlanmalı.',
    });
  }

  const token = String(req.headers?.authorization || '').startsWith('Bearer ')
    ? String(req.headers.authorization).slice(7).trim()
    : '';
  const user = token ? await verifyToken(token) : null;
  if (!user) return json(res, 401, { ok: false, error: 'unauthorized' });
  if (!(await isApproved(user.id, user.token))) {
    return json(res, 403, { ok: false, error: 'forbidden' });
  }

  if (!PUBLIC_KEY || !PRIVATE_KEY) {
    return json(res, 200, {
      ok: true,
      skipped: true,
      reason: 'VAPID anahtarları tanımlı değil; OneSignal bildirimleri kullanılıyor.',
    });
  }

  const payload = await readBody(req);
  const title = String(payload.title || 'EWatt').slice(0, 120);
  const body = String(payload.body || '').slice(0, 300);
  const dizgiBildirimi = payload.category === 'dizgi';
  const test = payload.test === true || String(payload.test) === 'true';
  const url = dizgiBildirimi ? '/?tab=dizgi' : '/';
  const client = dataClient(user.token);

  let rows: Array<Record<string, any>> = [];
  try {
    // select('*'): role kolonu migrate edilmemiş olsa bile okuma başarılı olur.
    const { data, error } = await client.from('push_subscriptions').select('*');
    if (error) throw error;
    const tumAbonelikler = data || [];
    rows = dizgiBildirimi
      ? tumAbonelikler.filter((row) => row.role === 'dizgi')
      : tumAbonelikler.filter((row) => row.role !== 'dizgi');
    if (!test && user.email) {
      const email = user.email.toLocaleLowerCase('tr');
      rows = rows.filter((row) => String(row.user_email || '').toLocaleLowerCase('tr') !== email);
    }
  } catch (error) {
    console.warn('[Push] Abonelikler okunamadı:', error instanceof Error ? error.name : 'bilinmeyen hata');
    return json(res, 200, { ok: true, skipped: true, reason: 'Abonelik tablosu okunamadı.' });
  }

  if (rows.length === 0) {
    return json(res, 200, { ok: true, skipped: true, reason: 'Kayıtlı abonelik yok.' });
  }

  const deadIds: string[] = [];
  let sent = 0;
  let failed = 0;
  const message = JSON.stringify({ title, body, url });

  for (const row of rows) {
    if (!row.endpoint || !row.p256dh || !row.auth) continue;
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        message,
        { TTL: 259200 }
      );
      sent += 1;
    } catch (error: any) {
      failed += 1;
      if (error?.statusCode === 410 || error?.statusCode === 404) deadIds.push(String(row.id));
      console.warn('[Push] Gönderim hatası:', error?.statusCode || error?.name || 'bilinmeyen hata');
    }
  }

  if (deadIds.length) {
    try {
      const { error } = await client.from('push_subscriptions').delete().in('id', deadIds);
      if (error) console.warn('[Push] Ölü abonelikler silinemedi:', error.code || 'bilinmeyen hata');
    } catch (error) {
      console.warn('[Push] Ölü abonelikler silinemedi:', error instanceof Error ? error.name : 'bilinmeyen hata');
    }
  }

  return json(res, 200, { ok: true, sent, failed, removed: deadIds.length });
}

export const config = { runtime: 'nodejs22.x' };
