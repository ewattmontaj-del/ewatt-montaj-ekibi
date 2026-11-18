-- ============================================================================
-- EWATT — KARGO TAKİP ALANLARI + "Kargoda" DURUMU
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın.
-- Dosya IDEMPOTENT'tir: birden fazla kez çalıştırılabilir.
--
-- Yapılanlar:
--   1) devices tablosuna kargo_firmasi ve kargo_takip_no kolonlarını ekler.
--   2) devices.durum üzerindeki CHECK kısıtını 'kargoda' değerini kabul
--      edecek şekilde günceller (varsa).
--
-- NOT: Mevcut kayıtlar korunur. Kargo alanları NULL olabilir; eski
--      kayıtlar kargo bilgisi olmadan çalışmaya devam eder.
-- ============================================================================

-- 1) Kargo alanları ---------------------------------------------------------
ALTER TABLE public.devices ADD COLUMN IF NOT EXISTS kargo_firmasi text;
ALTER TABLE public.devices ADD COLUMN IF NOT EXISTS kargo_takip_no text;

-- 2) durum CHECK kısıtı -----------------------------------------------------
DO $$
DECLARE
  c record;
BEGIN
  IF to_regclass('public.devices') IS NULL THEN
    RAISE NOTICE 'ATLANDI: public.devices tablosu bulunamadı.';
    RETURN;
  END IF;

  -- durum kolonunu kısıtlayan mevcut CHECK constraint'leri kaldır.
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'devices'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%durum%'
  LOOP
    EXECUTE format('ALTER TABLE public.devices DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;

  -- Yeni kısıt: İngilizce DB anahtarları + eski Türkçe değerler + kargoda.
  -- NOT VALID: mevcut satırlar taranmaz; yeni yazmalar yine de kontrol edilir.
  ALTER TABLE public.devices
    ADD CONSTRAINT devices_durum_check
    CHECK (
      durum IN (
        'received',
        'in_repair',
        'testing',
        'ready',
        'kargoda',
        'delivered',
        'Teslim Alındı',
        'Bakılıyor',
        'Test Ediliyor',
        'Teslime Hazır',
        'Kargoda',
        'Teslim Edildi'
      )
    ) NOT VALID;

  RAISE NOTICE 'devices.durum kısıtı kargoda değerini kabul edecek şekilde güncellendi.';
END $$;

-- PostgREST şema önbelleğini yenile (yeni kolonlar hemen görünsün).
NOTIFY pgrst, 'reload schema';

-- Doğrulama ---------------------------------------------------------------
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'devices'
  AND column_name IN ('kargo_firmasi', 'kargo_takip_no');
