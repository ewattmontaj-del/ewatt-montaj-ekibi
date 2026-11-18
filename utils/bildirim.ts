import { supabase } from '../src/supabaseClient';

export async function bildirimGonder(tip: string, detay: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  await fetch("/.netlify/functions/notify", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ tip, detay }),
  });
}
