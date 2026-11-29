import { supabase } from '../src/supabaseClient';

/** Sunucudan dönen gerçek sonuç; test butonu ve gönderen akışlar kullanır. */
export interface BildirimSonucu {
  ok: boolean;
  error?: string;
  recipients?: number;
  origin?: string;
  web_url?: string;
}

async function post(body: Record<string, unknown>): Promise<BildirimSonucu> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, error: 'Aktif oturum yok' };

  try {
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as Record<string, any> | null;
    if (!res.ok || data?.ok === false) {
      const detail =
        typeof data?.detail === 'string'
          ? data.detail
          : data?.detail
            ? JSON.stringify(data.detail)
            : '';
      return {
        ok: false,
        error: [data?.error || `Sunucu hatası (HTTP ${res.status})`, detail].filter(Boolean).join(' — '),
      };
    }
    return {
      ok: true,
      recipients: typeof data?.recipients === 'number' ? data.recipients : undefined,
      origin: data?.origin ? String(data.origin) : undefined,
      web_url: data?.web_url ? String(data.web_url) : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Ağ hatası' };
  }
}

export async function bildirimGonder(tip: string, detay: string) {
  return post({ tip, detay });
}

/**
 * Bildirim panelindeki "Test Bildirimi Gönder" butonu.
 * `test: true` olduğu için işlemi yapan cihaz da dahil tüm abonelere gider;
 * sunucunun gerçek yanıtı (alıcı sayısı / hata) arayüze döndürülür.
 */
export async function testBildirimGonder(tip = 'onay'): Promise<BildirimSonucu> {
  return post({
    tip,
    detay: `EWATT bildirim sistemi testi · ${new Date().toLocaleString('tr-TR')}`,
    test: true,
  });
}
