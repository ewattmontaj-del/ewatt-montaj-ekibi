/**
 * Vercel Function — POST /api/shipping/mark-shipped
 *
 * Body: { deviceId, carrier, trackingNumber }
 * Supabase oturum token'ı doğrulanır, ardından devices kaydı "Kargoda"
 * durumuna geçirilir. Yanıt hem mevcut istemcinin beklediği `ok` alanını hem
 * de istenen `success` alanını içerir.
 */

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = String(process.env.SUPABASE_ANON_KEY || '').trim();

function json(res, statusCode, body) {
  return res.status(statusCode).json(body);
}

function header(req, name) {
  const headers = req.headers || {};
  const value = headers[name.toLowerCase()] ?? headers[name];
  return Array.isArray(value) ? String(value[0] || '') : value ? String(value) : '';
}

function parseBody(req) {
  const raw = req.body;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;

  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) return {};

  const contentType = header(req, 'content-type').toLowerCase();
  if (contentType.includes('json') || text.trimStart().startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  const fields = {};
  for (const [key, value] of new URLSearchParams(text)) fields[key] = value;
  return fields;
}

function clean(value) {
  return String(value ?? '').trim();
}

/** Supabase Auth ile bearer token doğrulaması. */
async function authenticate(req, res) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    const missing = [
      !SUPABASE_URL && 'SUPABASE_URL',
      !SUPABASE_ANON_KEY && 'SUPABASE_ANON_KEY',
    ].filter(Boolean).join(', ');
    console.error('mark-shipped 500: eksik ortam değişkeni:', missing);
    return json(res, 500, { ok: false, error: `Eksik ortam değişkeni: ${missing}` });
  }

  const token = header(req, 'authorization').replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    console.error('mark-shipped 401: oturum doğrulanamadı');
    return json(res, 401, { ok: false, error: 'unauthorized' });
  }

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) {
      console.error('mark-shipped 401: oturum doğrulanamadı');
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }

    const authData = (await response.json()) || {};
    const userId = authData?.user?.id || authData?.id;
    if (!userId) {
      console.error('mark-shipped 401: oturum doğrulanamadı');
      return json(res, 401, { ok: false, error: 'unauthorized' });
    }
  } catch {
    console.error('mark-shipped 401: oturum doğrulanamadı');
    return json(res, 401, { ok: false, error: 'unauthorized' });
  }

  return null;
}

/** Kullanıcı token'ı ile devices kaydını günceller (RLS uygulanır). */
async function updateDevice(deviceId, updates, token) {
  let response;
  try {
    response = await fetch(
      `${SUPABASE_URL}/rest/v1/devices?id=eq.${encodeURIComponent(deviceId)}`,
      {
        method: 'PATCH',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(updates),
      }
    );
  } catch {
    return { error: 'Supabase bağlantısı kurulamadı.', status: 502 };
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message =
      payload && typeof payload.message === 'string' && payload.message
        ? payload.message
        : `Supabase güncelleme hatası (${response.status})`;
    return { error: message, status: response.status };
  }

  const rows = await response.json().catch(() => []);
  if (!Array.isArray(rows) || rows.length === 0) {
    return { error: 'Cihaz kaydı bulunamadı veya güncellenemedi.', status: 404 };
  }

  return { rows };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Sadece POST kabul edilir' });
  }

  const payload = parseBody(req);
  if (!payload) {
    return json(res, 400, { ok: false, error: 'Geçersiz istek gövdesi' });
  }

  const deviceId = clean(payload.deviceId);
  const carrier = clean(payload.carrier);
  const trackingNumber = clean(payload.trackingNumber);

  if (!deviceId) return json(res, 400, { ok: false, error: 'deviceId zorunludur' });
  if (!carrier) return json(res, 400, { ok: false, error: 'carrier zorunludur' });
  if (!trackingNumber) {
    return json(res, 400, { ok: false, error: 'trackingNumber zorunludur' });
  }

  const authError = await authenticate(req, res);
  if (authError) return authError;

  const token = header(req, 'authorization').replace(/^Bearer\s+/i, '').trim();
  const result = await updateDevice(
    deviceId,
    {
      durum: 'Kargoda',
      kargo_firmasi: carrier,
      kargo_takip_no: trackingNumber,
    },
    token
  );

  if (result.error) {
    return json(res, result.status || 500, { ok: false, error: result.error });
  }

  return json(res, 200, {
    ok: true,
    success: true,
    status: 'Kargoda',
    carrier,
    trackingNumber,
  });
}
