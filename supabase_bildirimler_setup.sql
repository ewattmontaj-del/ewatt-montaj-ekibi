-- =============================================================================
-- EWatt — Uygulama içi bildirimler
-- =============================================================================
-- YALNIZCA yeni `bildirimler` tablosunu oluşturur.
-- Mevcut tablolara (devices, customers, jobs, profiles, device_prices, ...)
-- dokunmaz. Bu dosya OTOMATİK ÇALIŞTIRILMAZ; Supabase SQL editöründe
-- elle çalıştırılması gerekir. Çalıştırılmadan da uygulama içi bildirimler
-- tarayıcıda çalışır; yalnızca cihazlar arası canlı paylaşım devre dışı kalır.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.bildirimler (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  actor text,
  read boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS bildirimler_created_at_idx
  ON public.bildirimler (created_at DESC);

ALTER TABLE public.bildirimler ENABLE ROW LEVEL SECURITY;

-- Okuma: giriş yapmış tüm kullanıcılar bildirimleri görebilir.
DROP POLICY IF EXISTS "Bildirimleri okuyabilir" ON public.bildirimler;
CREATE POLICY "Bildirimleri okuyabilir"
  ON public.bildirimler
  FOR SELECT
  TO authenticated
  USING (true);

-- Yazma: giriş yapmış kullanıcılar bildirim oluşturabilir.
DROP POLICY IF EXISTS "Bildirim oluşturabilir" ON public.bildirimler;
CREATE POLICY "Bildirim oluşturabilir"
  ON public.bildirimler
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- Okundu olarak işaretleme.
DROP POLICY IF EXISTS "Bildirim güncelleyebilir" ON public.bildirimler;
CREATE POLICY "Bildirim güncelleyebilir"
  ON public.bildirimler
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Canlı bildirimler için realtime yayını (yeni tablo; mevcut yayına dokunmaz).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'bildirimler'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bildirimler;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Realtime yayını eklenemedi; bildirimler yerel listede çalışmaya devam eder: %', SQLERRM;
END $$;
