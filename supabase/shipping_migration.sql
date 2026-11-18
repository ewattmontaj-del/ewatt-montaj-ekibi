-- ============================================================================
-- EWATT — KARGO / SEVKİYAT AKIŞI MIGRATION
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın.
-- Dosya IDEMPOTENT'tir: birden fazla kez çalıştırılabilir.
--
-- Yapılanlar:
--   1) devices tablosuna shipping_carrier, tracking_number, shipped_at,
--      received_at kolonlarını ekler.
--   2) Mevcut Türkçe kargo kolonlarındaki (kargo_firmasi, kargo_takip_no)
--      verileri yeni kolonlara kopyalar; eski kayıtlar kaybolmaz.
--   3) Teslim edilmiş kayıtlarda received_at alanını teslim_tarihi'nden doldurur.
--   4) PostgREST şema önbelleğini yeniler.
--
-- NOT: Uygulama geçiş süresince hem yeni (İngilizce) hem eski (Türkçe)
--      kolonlara yazar. Bu yüzden mevcut ekranlar bozulmaz.
-- ============================================================================

-- 1) Yeni kargo / sevkiyat kolonları ----------------------------------------
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS shipping_carrier text,
  ADD COLUMN IF NOT EXISTS tracking_number text,
  ADD COLUMN IF NOT EXISTS shipped_at timestamptz,
  ADD COLUMN IF NOT EXISTS received_at timestamptz;

-- 2) Eski kayıtları yeni kolonlara taşı -------------------------------------
UPDATE public.devices
SET shipping_carrier = kargo_firmasi
WHERE shipping_carrier IS NULL AND kargo_firmasi IS NOT NULL;

UPDATE public.devices
SET tracking_number = kargo_takip_no
WHERE tracking_number IS NULL AND kargo_takip_no IS NOT NULL;

-- 3) Teslim edilmiş kayıtlarda teslim zamanını doldur -----------------------
UPDATE public.devices
SET received_at = teslim_tarihi
WHERE received_at IS NULL AND teslim_tarihi IS NOT NULL;

-- 4) PostgREST şema önbelleğini yenile --------------------------------------
NOTIFY pgrst, 'reload schema';
