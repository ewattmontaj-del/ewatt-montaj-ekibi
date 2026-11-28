-- =============================================================================
-- EWATT — Dizgi Atölyesi bildirim kapsamı (v22)
-- =============================================================================
-- Çalıştırma: Supabase SQL Editor. v20 + v21'den SONRA uygulanır.
--
-- 1) `bildirimler.category`: dizgi bildirimlerini açıkça işaretler. Kolon
--    yoksa uygulama eski davranışa (başlık analizine) düşer; hata oluşmaz.
-- 2) `push_subscriptions.role`: Web Push aboneliğinin cihaz rolü. Sunucu
--    dizgi dışı bildirimleri `role = 'dizgi'` kayıtlarına göndermez.
-- =============================================================================

ALTER TABLE public.bildirimler
  ADD COLUMN IF NOT EXISTS category text;

CREATE INDEX IF NOT EXISTS bildirimler_category_created_idx
  ON public.bildirimler (category, created_at DESC);

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS role text;

CREATE INDEX IF NOT EXISTS push_subscriptions_role_idx
  ON public.push_subscriptions (role);

-- Mevcut abonelikler "dizgi dışı" olarak kalır; dizgi hesabı bir sonraki
-- izin/onay akışında kendi kaydını 'dizgi' olarak günceller.
UPDATE public.push_subscriptions
   SET role = 'dizgi'
 WHERE role IS NULL
   AND lower(coalesce(user_email, '')) LIKE '%dizgi%';

NOTIFY pgrst, 'reload schema';
