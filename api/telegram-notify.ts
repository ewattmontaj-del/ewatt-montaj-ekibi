/**
 * Telegram Bot API köprüsü — Vercel Function.
 *
 * Varsayılan akış iletişim / montaj talebidir ve herkese açıktır. Gövdeye
 * `tip: "genel"` eklenirse uygulama içi bildirim metni gönderilir ve istek
 * Supabase oturum token'ı ile doğrulanır. Bot token, sohbet kimliği ve
 * Supabase anahtarları yalnızca ortam değişkenlerinden okunur; kodda, logda
 * veya yanıtta görünmez. Honeypot doluysa sessizce 200 dönülür.
 */
import {
  VercelRequest,
  VercelResponse,
  cleanText,
  header,
  isApproved,
  json,
  readBody,
  verifyToken,
} from './_shared';

const TELEGRAM_API = 'https://api.telegram.org';
const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';
const MAX_LEN = 500;

function pick(payload: Record<string, any>, aliases: string[]): string {
  for (const key of aliases) {
    const value = cleanText(payload[key], MAX_LEN);
    if (value) return value;
  }
  return '';
}

function isAllowedOrigin(req: VercelRequest): boolean {
  const origin = header(req, 'origin').trim();
  // Aynı kökenli bazı istemciler POST'ta Origin başlığı göndermez; genel
  // bildirimler zaten Supabase oturumu ile doğrulanır, iletişim formu ise
  // honeypot ile korunur. Bu yüzden başlık yoksa istek kabul edilir.
  if (!origin) return true;

  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }

  const allowed = new Set([new URL(CANLI_SITE_URL).hostname]);
  for (const key of ['URL', 'DEPLOY_PRIME_URL', 'VERCEL_URL']) {
    const value = String(process.env[key] || '').trim();
    if (!value) continue;
    try {
      allowed.add(new URL(value.startsWith('http') ? value : `https://${value}`).hostname);
    } catch {
      // Geçersiz dağıtım adresi yok sayılır.
    }
  }
  if (host === 'localhost' || host === '127.0.0.1') return true;
  return allowed.has(host);
}

function redact(text: string, secrets: string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join('[REDACTED]');
  }
  return out.slice(0, 300);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<VercelResponse> {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Sadece POST kabul edilir' });
  }
  if (!isAllowedOrigin(req)) {
    console.warn('[Telegram] Origin doğrulanamadı');
    return json(res, 403, { ok: false, error: 'Origin doğrulanamadı' });
  }

  const payload = await readBody(req);
  if (pick(payload, ['website', 'Website', 'website_url'])) {
    return json(res, 200, { ok: true });
  }

  const general = pick(payload, ['tip', 'type']).toLowerCase() === 'genel';
  if (general) {
    // authorizeGeneral yalnızca hata yanıtı döner; başarıda null.
    const token = header(req, 'authorization').replace(/^Bearer\s+/i, '').trim();
    const user = token ? await verifyToken(token) : null;
    if (!user) return json(res, 401, { ok: false, error: 'unauthorized' });
    if (!(await isApproved(user.id, user.token))) {
      return json(res, 403, { ok: false, error: 'forbidden' });
    }
  }

  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) {
    return json(res, 500, {
      ok: false,
      error: 'Eksik ortam değişkeni: TELEGRAM_BOT_TOKEN ve TELEGRAM_CHAT_ID tanımlanmalı.',
    });
  }

  const ad = pick(payload, [
    'ad', 'Ad', 'name', 'Name', 'fullName', 'full_name',
    'customerName', 'customer_name', 'ad_soyad', 'adSoyad',
  ]);
  const telefon = pick(payload, ['telefon', 'Telefon', 'phone', 'Phone', 'customerPhone', 'customer_phone', 'tel']);
  const adres = pick(payload, [
    'adres', 'Adres', 'address', 'Address', 'customerAddress', 'customer_address', 'ilce', 'ilçe', 'Ilce',
  ]);
  const mesaj = pick(payload, ['mesaj', 'Mesaj', 'message', 'Message', 'notes', 'not', 'Not', 'aciklama']);

  let text: string;
  if (general) {
    const baslik = pick(payload, ['baslik', 'ad', 'title']) || 'EWatt Bildirimi';
    const metin = pick(payload, ['mesaj', 'body', 'metin']);
    text = [baslik, metin].filter(Boolean).join('\n');
  } else {
    if (!ad || !telefon) {
      return json(res, 400, { ok: false, error: 'ad ve telefon alanları zorunludur' });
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
  let tgResponse: Response;
  try {
    tgResponse = await fetch(`${TELEGRAM_API}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch (error) {
    console.warn(
      '[Telegram] İstek başarısız:',
      redact(error instanceof Error ? error.message : 'bilinmeyen hata', secrets)
    );
    return json(res, 502, { ok: false, error: 'Telegram isteği başarısız' });
  }

  const tgBody = (await tgResponse.json().catch(() => ({}))) as Record<string, any>;
  if (!tgResponse.ok || tgBody.ok === false) {
    console.warn(
      '[Telegram] Yanıt başarısız:',
      tgResponse.status,
      redact(String(tgBody.description || tgResponse.statusText || 'bilinmeyen hata'), secrets)
    );
    return json(res, 502, { ok: false, error: 'Telegram yanıtı başarısız' });
  }

  return json(res, 200, { ok: true });
}

export const config = { runtime: 'nodejs22.x' };
