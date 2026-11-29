/**
 * Vercel Functions için ortak yardımcılar.
 *
 * Bu dosya alt çizgi ile başladığı için Vercel tarafından rota olarak
 * yayınlanmaz; yalnızca /api/notify, /api/push ve /api/telegram-notify
 * tarafından içe aktarılır. Gizli anahtarlar yalnızca process.env üzerinden
 * okunur ve asla istemciye gönderilmez.
 */

export interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: unknown): VercelResponse;
  setHeader(name: string, value: string): VercelResponse;
}

/** Bildirimlerde tıklanacak canlı adres; OneSignal App origin'i de budur. */
export const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';

/** Herkese açık Supabase değerleri, ortam değişkeni yoksa bilinen canlı değer. */
const SUPABASE_URL =
  String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim() ||
  'https://atnwikbqwhosbsvmgpxg.supabase.co';
const SUPABASE_ANON_KEY =
  String(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim() ||
  'sb_publishable_aTwB-2rV7fcJNccptOsB0g_P_qvtB6f';

/** Yazma işlemleri için service_role yalnızca sunucuda kullanılır. */
export const SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

export function json(res: VercelResponse, statusCode: number, body: unknown): VercelResponse {
  return res.status(statusCode).json(body);
}

export function header(req: VercelRequest, name: string): string {
  const headers = req.headers || {};
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? String(value[0] || '') : value ? String(value) : '';
}

/** "Bearer <token>" başlığından oturum token'ını çıkarır. */
export function getBearerToken(req: VercelRequest): string {
  const auth = header(req, 'authorization');
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
}

export interface AuthUser {
  id: string;
  email: string;
  token: string;
}

/** Supabase Auth ile oturum doğrular; geçersizse null döner. */
export async function verifyToken(token: string): Promise<AuthUser | null> {
  if (!token) return null;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, any>;
    const id = data?.user?.id || data?.id;
    if (!id) return null;
    return {
      id: String(id),
      email: String(data?.user?.email || data?.email || ''),
      token,
    };
  } catch {
    return null;
  }
}

/** profiles.approval_status === 'approved' kontrolü (service_role varsa onunla). */
export async function isApproved(userId: string, token: string): Promise<boolean> {
  try {
    const key = SERVICE_ROLE_KEY || token;
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=approval_status`,
      {
        headers: {
          apikey: SERVICE_ROLE_KEY || SUPABASE_ANON_KEY,
          Authorization: `Bearer ${key}`,
        },
      }
    );
    if (!response.ok) return false;
    const rows = (await response.json()) as Array<{ approval_status?: string }>;
    return Array.isArray(rows) && rows[0]?.approval_status === 'approved';
  } catch {
    return false;
  }
}

/** Vercel JSON gövdesini ya da form-urlencoded metni okur. */
export async function readBody(req: VercelRequest): Promise<Record<string, any>> {
  const raw = req.body;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) return {};
  const contentType = header(req, 'content-type').toLowerCase();
  if (contentType.includes('json') || text.trimStart().startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  const fields: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(text)) fields[key] = value;
  return fields;
}

export function cleanText(value: unknown, max = 500): string {
  return String(value ?? '').trim().slice(0, max);
}
