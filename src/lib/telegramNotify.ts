/**
 * Uygulama içi bildirimleri Telegram'a ileten istemci köprüsü.
 *
 * Genel bildirimler Supabase oturum token'ı ile doğrulanır. Aktif oturum
 * yoksa gönderim atlanır; ağ/Telegram hataları akışı durdurmaz, yalnızca
 * konsola uyarı yazılır. Token ve diğer gizli değerler burada tutulmaz.
 *
 * GitHub Pages / Electron / Capacitor gibi statik ortamlarda göreli /api yolu
 * çalışmadığı için VITE_PUBLIC_SITE_URL (veya bilinen canlı Vercel adresi)
 * üzerinden mutlak uç nokta kullanılır.
 */
import { supabase } from '../supabaseClient';

const CANLI_SITE_URL = 'https://ewatt-stk-mfg-srv.vercel.app';

function resolveTelegramEndpoint(): string {
  const configured = String(import.meta.env.VITE_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  const base = configured || CANLI_SITE_URL;
  // Yerel geliştirmede aynı origin'deki /api yolunu kullan (server.ts/proxy).
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return '/api/telegram-notify';
    // Aynı host üzerindeyse (Vercel) göreli yol yeterli ve CORS sorunu çıkmaz.
    try {
      if (configured && new URL(base).host === window.location.host) return '/api/telegram-notify';
    } catch {
      // Geçersiz URL: aşağıdaki mutlak adrese düş.
    }
  }
  return `${base}/api/telegram-notify`;
}

const ENDPOINT = resolveTelegramEndpoint();

export async function sendTelegramNotification(input: {
  title: string;
  body: string;
  category?: 'dizgi';
  actor?: string;
}): Promise<void> {
  let token: string | undefined;
  try {
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token;
  } catch {
    token = undefined;
  }

  if (!token) {
    console.warn('Telegram bildirimi atlandı: aktif Supabase oturumu yok.');
    return;
  }

  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        tip: 'genel',
        category: input.category || null,
        ad: input.title,
        telefon: '',
        adres: '',
        mesaj: input.body,
        baslik: input.title,
        actor: input.actor || '',
      }),
    });
    if (!res.ok) {
      console.warn('Telegram bildirimi gönderilemedi (HTTP ' + res.status + ').');
    }
  } catch {
    console.warn('Telegram bildirimi gönderilemedi.');
  }
}
