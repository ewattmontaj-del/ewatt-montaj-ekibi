import { createClient } from "@supabase/supabase-js";

const ONESIGNAL_APP_ID = process.env.ONESIGNAL_APP_ID || process.env.VITE_ONESIGNAL_APP_ID;
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const ORIGIN = process.env.URL || process.env.APP_URL || "https://ewatt-stk-mfg-srv.vercel.app";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const BILDIRIM_TIPLERI = {
  teknik_servis: { baslik: "Teknik Servise Cihaz Geldi! 🔧", sekme: "panel" },
  musteriler: { baslik: "Yeni Müşteri Eklendi! 👤", sekme: "musteriler" },
  cihaz_takibi: { baslik: "Cihaz Takibine Yeni Cihaz Eklendi! 📍", sekme: "cihaz_takip" },
  fiyat: { baslik: "Fiyat Tablosuna Cihaz Eklendi! 💰", sekme: "fiyat_tablosu" },
  siparis: { baslik: "Yeni Sipariş Geldi! 📦", sekme: "siparisler" },
  onay: { baslik: "Onay Bekleyen İş Var! ⏳", sekme: "onaylar" },
  dizgi: { baslik: "EWATT Dizgi Atölyesi — Yeni Talimat 🧩", sekme: "dizgi" },
};

export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Sadece POST" });
  const token = event.headers.authorization?.replace("Bearer ", "");
  if (!token) return json(401, { error: "Giriş gerekli" });
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return json(401, { error: "Geçersiz oturum" });

  const profileClient = SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
  const { data: profile } = await profileClient
    .from("profiles")
    .select("approval_status")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || profile.approval_status !== "approved") {
    return json(403, { error: "Onaylanmamış hesap" });
  }

  const { tip, detay, category } = JSON.parse(event.body || "{}");
  if (!BILDIRIM_TIPLERI[tip]) return json(400, { error: "Geçersiz tip" });
  if (!detay) return json(400, { error: "Detay gerekli" });
  const { baslik, sekme } = BILDIRIM_TIPLERI[tip];

  // Dizgi Atölyesi cihazları yalnızca dizgi bildirimi alır; teknik servis,
  // sipariş, stok ve onay push'ları bu cihazlara hiç gönderilmez.
  const dizgiBildirimi = tip === "dizgi" || category === "dizgi";
  const hedefleme = dizgiBildirimi
    ? { filters: [{ field: "tag", key: "role", relation: "=", value: "dizgi" }] }
    : {
        included_segments: ["Subscribed Users"],
        filters: [{ field: "tag", key: "role", relation: "!=", value: "dizgi" }],
      };

  const res = await fetch("https://api.onesignal.com/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Key ${process.env.ONESIGNAL_REST_API_KEY}` },
    body: JSON.stringify({
      app_id: ONESIGNAL_APP_ID,
      ...hedefleme,
      headings: { en: baslik, tr: baslik },
      contents: { en: detay, tr: detay },
      url: `${ORIGIN}/?tab=${sekme}`,
      priority: 10,
      ttl: 3600,
    }),
  });
  return json(res.status, await res.json());
}
function json(statusCode, body) {
  return { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
