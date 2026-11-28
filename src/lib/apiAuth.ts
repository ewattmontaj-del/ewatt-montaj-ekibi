import { supabase } from '../supabaseClient';

/**
 * Dahili API isteklerine Supabase oturum token'ını ekler.
 * Token yoksa başlık gönderilmez; sunucu / Netlify Function isteği zaten reddeder.
 */
export async function getSupabaseAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}
