/**
 * Uygulama içi bildirimleri Telegram'a ileten istemci köprüsü.
 *
 * Genel bildirimler Supabase oturum token'ı ile doğrulanır. Aktif oturum
 * yoksa gönderim atlanır; ağ/ Telegram hataları akışı durdurmaz, yalnızca
 * konsola uyarı yazılır. Token ve diğer gizli değerler burada tutulmaz.
 */
import { supabase } from '../supabaseClient';

/** Telegram köprüsü artık Netlify/Supabase Function değil Vercel Function. */
const ENDPOINT = '/api/telegram-notify';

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
