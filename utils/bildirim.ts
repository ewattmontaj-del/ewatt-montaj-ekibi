import { supabase } from '../src/supabaseClient';
import { preparePushForTest } from '../src/notifications';

/** Sunucudan dönen gerçek sonuç; test butonu ve gönderen akışlar kullanır. */
export interface BildirimSonucu {
  ok: boolean;
  error?: string;
  recipients?: number;
  origin?: string;
  web_url?: string;
  /** Sunucunun kullandığı hedefleme yöntemi (subscription / segment / filters). */
  targeting?: string;
  /** Test cihaz kimliği alınamadıysa sunucunun bilgilendirmesi. */
  notice?: string;
}

const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';

function resolveNotifyEndpoint(): string {
  const configured = String(import.meta.env.VITE_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  const base = configured || CANLI_SITE_URL;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return '/api/notify';
    try {
      if (configured && new URL(base).host === window.location.host) return '/api/notify';
    } catch {
      // Geçersiz URL: aşağıdaki mutlak adrese düş.
    }
  }
  return `${base}/api/notify`;
}

async function post(body: Record<string, unknown>): Promise<BildirimSonucu> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, error: 'Aktif oturum yok' };

  try {
    const res = await fetch(resolveNotifyEndpoint(), {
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
      targeting: data?.targeting ? String(data.targeting) : undefined,
      notice: data?.notice ? String(data.notice) : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Ağ hatası' };
  }
}

export async function bildirimGonder(
  tip: string,
  detay: string,
  ek?: Record<string, unknown>
) {
  return post({ tip, detay, ...(ek || {}) });
}

/**
 * Bildirim panelindeki "Test Bildirimi Gönder" butonu.
 *
 * Tek seferlik akış: izin iste → opt-in → mevcut Subscription ID'yi gönder.
 * Döngü/yoklama yoktur; buton tıklaması kısa sürede tamamlanır.
 */
export async function testBildirimGonder(tip = 'onay'): Promise<BildirimSonucu> {
  const push = await preparePushForTest();

  if (!push.configured) {
    return { ok: false, error: 'OneSignal yapılandırılmamış (VITE_ONESIGNAL_APP_ID eksik).' };
  }
  if (!push.supported) {
    return {
      ok: false,
      error:
        'Bu tarayıcı/cihaz web push bildirimlerini desteklemiyor. iPhone/iPad için uygulamayı ana ekrana ekleyin (iOS 16.4+).',
    };
  }
  if (push.permission === 'denied') {
    return {
      ok: false,
      error:
        'Bildirim izni reddedilmiş. Tarayıcı adres çubuğundaki site ayarlarından bildirim iznini açıp tekrar deneyin.',
    };
  }
  if (push.permission !== 'granted') {
    return {
      ok: false,
      error:
        'Bildirim izni verilmedi. Açılan izin penceresinde "İzin Ver" seçeneğini onaylayıp tekrar deneyin.',
    };
  }

  const sonuc = await post({
    tip,
    detay: `EWATT bildirim sistemi testi · ${new Date().toLocaleString('tr-TR')}`,
    test: true,
    ...(push.subscriptionId ? { subscription_id: push.subscriptionId } : {}),
  });

  if (!sonuc.ok && /not subscribed|abone değil/i.test(String(sonuc.error || ''))) {
    return {
      ...sonuc,
      error:
        'Cihaz aboneliği OneSignal tarafında aktif değil. Bildirim iznini kontrol edin, sayfayı yenileyip tekrar deneyin.',
    };
  }
  return sonuc;
}
