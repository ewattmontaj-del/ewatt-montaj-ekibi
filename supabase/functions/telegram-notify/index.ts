/**
 * Supabase Edge Function — uygulama içi bildirimleri Telegram'a iletir.
 *
 * Token ve sohbet kimliği yalnızca Deno.env.get ile okunur; kodda, logda veya
 * yanıtta görünmez. İstek Supabase oturum token'ı ile doğrulanır. Netlify
 * fonksiyonu korunur; istemci yeni adresi kullanır.
 */

// @ts-ignore Deno "npm:" specifier'ı Vite/tsconfig tarafından çözümlenmez; deploy sırasında Deno çözer.
import { createClient } from 'npm:@supabase/supabase-js@2';

// Deno çalışma zamanı tipleri proje tsconfig'inde yer almadığı için yerel bildirim.
declare const Deno: {
  serve(handler: (request: Request) => Promise<Response> | Response): void;
  env: { get(name: string): string | undefined };
};

const MAX_LEN = 500;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': 'https://ewatt-stk-mfg-srv.vercel.app',
} as const;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function clean(value: unknown): string {
  return String(value ?? '').trim().slice(0, MAX_LEN);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
      },
    });
  }

  if (req.method !== 'POST') {
    return json(405, { ok: false, error: 'Sadece POST kabul edilir' });
  }

  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    console.error('telegram-notify 401: oturum doğrulanamadı');
    return json(401, { ok: false, error: 'unauthorized' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!supabaseUrl || !anonKey) {
    console.error('telegram-notify 500: eksik ortam değişkeni SUPABASE_URL, SUPABASE_ANON_KEY');
    return json(500, { ok: false, error: 'Eksik ortam değişkeni: SUPABASE_URL, SUPABASE_ANON_KEY' });
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    console.error('telegram-notify 401: oturum doğrulanamadı');
    return json(401, { ok: false, error: 'unauthorized' });
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('approval_status, role')
    .eq('id', data.user.id)
    .maybeSingle();
  if (!profile || profile.approval_status !== 'approved') {
    console.error('telegram-notify 403: onaylanmamış hesap');
    return json(403, { ok: false, error: 'forbidden' });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = await req.json();
    payload = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return json(400, { ok: false, error: 'Geçersiz istek gövdesi' });
  }

  // Dizgi Atölyesi hesabı yalnızca dizgi olaylarını Telegram'a iletebilir;
  // teknik servis / sipariş / stok / onay bildirimleri bu hesaptan çıkmaz.
  const callerRole = clean(profile?.role).toLowerCase();
  const dizgiBildirimi =
    clean(payload.category).toLowerCase() === 'dizgi' ||
    clean(payload.tip).toLowerCase() === 'dizgi';
  if (callerRole === 'dizgi' && !dizgiBildirimi) {
    return json(200, { ok: true, skipped: true, reason: 'Dizgi dışı bildirim atlandı.' });
  }

  const title = clean(payload.title);
  const body = clean(payload.body);
  const text = `${title}\n${body}`;

  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
  const chatId = Deno.env.get('TELEGRAM_CHAT_ID') || '';
  if (!botToken || !chatId) {
    console.error('telegram-notify 500: eksik ortam değişkeni TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID');
    return json(500, {
      ok: false,
      error: 'Eksik ortam değişkeni: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID',
    });
  }

  let tgResponse: Response;
  try {
    tgResponse = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch (err) {
    console.error('telegram-notify 502: Telegram isteği başarısız', (err as Error)?.name || 'bilinmeyen hata');
    return json(502, { ok: false, error: 'Telegram isteği başarısız' });
  }

  let tgBody: { ok?: boolean } = {};
  try {
    tgBody = (await tgResponse.json()) as { ok?: boolean };
  } catch {
    tgBody = {};
  }

  if (!tgResponse.ok || tgBody.ok === false) {
    console.error('telegram-notify 502: Telegram yanıtı başarısız', tgResponse.status);
    return json(502, { ok: false, error: 'Telegram yanıtı başarısız' });
  }

  return json(200, { ok: true });
});
