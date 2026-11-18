-- ============================================================================
-- EWATT — TEKNİSYEN ALANI MIGRATION
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın.
-- Dosya IDEMPOTENT'tir: birden fazla kez çalıştırılabilir.
--
-- Yapılanlar:
--   1) devices tablosuna technician (text) kolonunu ekler.
--   2) PostgREST şema önbelleğini yeniler.
--
-- NOT: Eski kayıtlarda bu alan boş (NULL) olabilir; bu bir hata değildir.
--      Uygulama boş değeri "belirtilmemiş" olarak gösterir.
-- ============================================================================

ALTER TABLE public.devices ADD COLUMN IF NOT EXISTS technician text;

NOTIFY pgrst, 'reload schema';
