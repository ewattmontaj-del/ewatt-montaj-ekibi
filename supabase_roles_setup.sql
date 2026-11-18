-- ============================================================================
-- EWATT — E-POSTA TABANLI ROL SİSTEMİ (admin / montaj)
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın.
-- Dosya tamamen IDEMPOTENT'tir: istediğiniz kadar tekrar çalıştırabilirsiniz.
--
-- NE YAPAR?
--   1) public.profiles tablosu yoksa oluşturur (id uuid, email text unique, role text).
--   2) Mevcut tabloda eksik olan kolonları ekler (hiçbir kolonu SİLMEZ).
--   3) Auth'ta hesabı olup profiles satırı olmayan iki e-postayı ekler.
--   4) Rolleri yazar:
--        badralbadralmahmoud2003@gmail.com  -> role = 'admin',  onaylı, kurucu
--        ewattmontaj@gmail.com              -> role = 'montaj', onaylı
--   5) Yönetici kontrol fonksiyonuna 'admin' rolünü de ekler (mevcut roller korunur).
--
-- NOT: Bu dosya auth.users içindeki şifrelere DOKUNMAZ.
--      Şifre sıfırlamak için en alttaki OPSİYONEL bölümü kullanın.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) TABLO (yoksa oluştur — varsa hiçbir şey değiştirmez)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY,
  email text,
  role text
);

-- ---------------------------------------------------------------------------
-- 2) MEVCUT ŞEMAYI TAMAMLA (yalnızca eksik kolonları ekler)
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS approval_status text DEFAULT 'pending';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_founder boolean DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme text DEFAULT 'dark';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- E-posta tekil indeksi (aynı e-posta iki kez olmasın).
-- Tabloda mükerrer kayıt varsa indeks oluşturulmaz, sadece uyarı verir.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'profiles'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%email%'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE email IS NOT NULL
      GROUP BY lower(email)
      HAVING count(*) > 1
    ) THEN
      CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_unique ON public.profiles (lower(email));
    ELSE
      RAISE NOTICE 'profiles: ayni e-posta birden fazla satirda; tekil indeks atlandi.';
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3) AUTH'TA OLUP PROFİLİ OLMAYAN HESAPLARI EKLE
-- ---------------------------------------------------------------------------
INSERT INTO public.profiles (id, email, full_name, role, approval_status, is_founder, theme)
SELECT
  u.id,
  lower(u.email),
  COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), u.email),
  CASE
    WHEN lower(u.email) = 'badralbadralmahmoud2003@gmail.com' THEN 'admin'
    ELSE 'montaj'
  END,
  'approved',
  (lower(u.email) = 'badralbadralmahmoud2003@gmail.com'),
  'dark'
FROM auth.users u
WHERE lower(u.email) IN (
  'badralbadralmahmoud2003@gmail.com',
  'ewattmontaj@gmail.com'
)
AND NOT EXISTS (
  SELECT 1 FROM public.profiles p
  WHERE p.id = u.id OR lower(p.email) = lower(u.email)
);

-- ---------------------------------------------------------------------------
-- 4) ROLLERİ YAZ
-- ---------------------------------------------------------------------------
-- Yönetici: role = admin (is_founder=true → mevcut RLS yönetici kontrolleri bozulmaz)
UPDATE public.profiles
SET role = 'admin',
    approval_status = 'approved',
    is_founder = true,
    approved_at = COALESCE(approved_at, now()),
    updated_at = now()
WHERE lower(email) = 'badralbadralmahmoud2003@gmail.com';

-- Montaj ekibi: role = montaj, onaylı
UPDATE public.profiles
SET role = 'montaj',
    approval_status = 'approved',
    is_founder = false,
    approved_at = COALESCE(approved_at, now()),
    updated_at = now()
WHERE lower(email) = 'ewattmontaj@gmail.com';

-- ---------------------------------------------------------------------------
-- 5) MEVCUT YÖNETİCİ KONTROLÜNÜ KORU + 'admin' ROLÜNÜ EKLE
--    (Supabase RLS politikaları bu fonksiyonu kullanır.)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ewatt_is_profile_manager() RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RETURN false;
  END IF;

  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name IN ('id', 'role', 'approval_status', 'is_founder')) < 4 THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND approval_status = 'approved'
      AND (is_founder OR role IN ('Yönetici', 'Müdür', 'admin'))
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 6) DOĞRULAMA (SQL Editor sonuç ekranında görünür)
-- ---------------------------------------------------------------------------
SELECT id, email, role, approval_status, is_founder
FROM public.profiles
WHERE lower(email) IN (
  'badralbadralmahmoud2003@gmail.com',
  'ewattmontaj@gmail.com'
)
ORDER BY email;

-- ============================================================================
-- OPSİYONEL: ewattmontaj@gmail.com için geçici şifre belirleme
-- ----------------------------------------------------------------------------
-- Yalnızca bu hesabın şifresini bilmiyorsanız ve sıfırlamak istiyorsanız
-- aşağıdaki 3 satırın başındaki "--" işaretlerini kaldırıp çalıştırın.
-- Geçici şifre: Ewatt-Montaj-2026!
-- ----------------------------------------------------------------------------
-- UPDATE auth.users
-- SET encrypted_password = crypt('Ewatt-Montaj-2026!', gen_salt('bf')),
--     updated_at = now()
-- WHERE lower(email) = 'ewattmontaj@gmail.com';
-- ============================================================================
