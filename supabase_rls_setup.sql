-- ======================================================================
-- EWATT ŞARJ TEKNİK SERVİS - SUPABASE RLS KURULUMU (v3 - KOLON DÜZELTMELİ)
-- ======================================================================
-- Supabase Dashboard > SQL Editor'de çalıştırın.
--
-- v2'DEKİ HATA NEYDİ?
--   * "ERROR: 42703: column "approval_status" does not exist (LINE 230)"
--   * Sebep: LANGUAGE sql fonksiyon gövdeleri CREATE anında doğrulanır.
--     Sizin veritabanınızda "profiles" tablosu zaten VAR ama onay durumu
--     muhtemelen farklı bir kolon adında tutulduğu için "approval_status"
--     kolonu yoktu; ewatt_is_profile_manager fonksiyonu bu yüzden
--     oluşturulamadı ve betik orada durdu.
--
-- v3 ÇÖZÜMÜ:
--   1) EN BAŞTA ayrı bir bölüm "profiles" tablosunu kontrol eder ve
--      uygulamanın beklediği TÜM kolonları (id, email, full_name, role,
--      avatar, approval_status, is_founder, theme, approved_at,
--      created_at, updated_at) ADD COLUMN IF NOT EXISTS ile ekler.
--      - Kolon zaten varsa DOKUNMAZ (eski veriniz korunur).
--      - Kolon yeni ekleniyorsa mevcut satırlar güvenli default'lar alır
--        (approval_status = 'pending', role = 'Montaj Ekibi',
--        is_founder = false, theme = 'dark' vb.).
--      - Eski/farklı isimli kolonlardan veri TAŞINMAZ (istek böyleydi).
--   2) Fonksiyonlar, kolonlar garanti eklendikten SONRA oluşturulur.
--   3) Fonksiyonlar plpgsql diline çevrildi: plpgsql gövdesi CREATE
--      anında kolon adlarını doğrulamaz (v2'deki hatanın asıl sebebi
--      LANGUAGE sql kullanılmasıydı). Ayrıca her fonksiyon, baktığı
--      kolonların varlığını ÖNCE kontrol eder; kolon yoksa HATA
--      FIRLATMAZ, güvenli bir değerle devam eder (yönetici kontrolü
--      "false" döner, profil senkronizasyonu satır açmayı atlar).
--   4) Profil senkronizasyon tetikleyicisinde ON CONFLICT (id) yerine
--      varlık kontrolü kullanıldı: eski tablolarda id için UNIQUE kısıt
--      olmayabilir; ON CONFLICT (id) o durumda hata verirdi.
--   5) Her tablonun tüm işlemleri DO bloğunda; to_regclass() ile tablo
--      yoksa o bölüm NOTICE ile ATLANIR (device_prices gibi) ve betik
--      hata verip durmaz.
--   6) Tamamen İDEMPOTENTTİR: istediğiniz kadar tekrar çalıştırabilirsiniz.
--      (Önceki başarısız deneme hiçbir şey uygulamamış ya da yarım
--      uygulamış olsa bile bu dosya her koşulda doğru son duruma getirir.)
--
-- TABLO DURUMU (bu projede):
--   profiles      : VAR (farklı kolon adları olabilir) -> önce kolonları
--                   tamamlanır, sonra güvenliği uygulanır
--   jobs          : VAR    -> GÜVENLİK uygulanır (RLS + sahiplik kuralları)
--   customers     : VAR    -> mevcut AÇIK erişim yeniden kurulur (bilinçli
--                            karar: link ile gelen giriş yapmayan müşteriler
--                            cihaz takibini okuduğu için anon açık kalır)
--   devices       : VAR    -> customers ile aynı: mevcut açık erişim korunur
--   device_prices : YOK    -> otomatik ATLANIR (hata vermez)
-- ======================================================================


-- ======================================================================
-- BÖLÜM 1: PROFILES TABLOSU + KOLONLARI (HER ŞEYDEN ÖNCE BU ÇALIŞIR)
--   Uygulama profiles tablosunda şu kolonları bekler:
--     id, email, full_name, role, avatar, approval_status, is_founder,
--     theme, approved_at, created_at, updated_at
-- ======================================================================

-- 1a. Tablo hiç yoksa tam şema ile oluştur (zaten varsa DOKUNMAZ).
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      email text,
      full_name text NOT NULL DEFAULT '',
      role text NOT NULL DEFAULT 'Montaj Ekibi',
      avatar text,
      approval_status text NOT NULL DEFAULT 'pending',
      is_founder boolean NOT NULL DEFAULT false,
      theme text NOT NULL DEFAULT 'dark',
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    RAISE NOTICE 'profiles tablosu yoktu; tam sema ile olusturuldu.';
  ELSE
    RAISE NOTICE 'profiles tablosu zaten var; eksik kolonlar kontrol edilecek.';
  END IF;
END
$$;

-- 1b. Durum tespiti:
--     * Eksik kolonları listeler (bilgi amaçlı NOTICE; 1c ekler).
--     * TEK bilinen sert kontrol: "id" kolonu var ama uuid DEĞİLSE net
--       mesajla durur (politikalar id = auth.uid() karşılaştırması
--       yapar; tip uyuşmazlığı otomatik ve güvenli biçimde düzeltilemez).
DO $$
DECLARE
  k text;
  eksikler text := '';
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'id'
      AND data_type <> 'uuid'
  ) THEN
    RAISE EXCEPTION 'profiles.id kolonu "%" tipinde; uuid bekleniyordu. (id değerleri geçerli uuid metinse şu komutla düzeltilebilir: ALTER TABLE public.profiles ALTER COLUMN id TYPE uuid USING id::uuid; -- sonra bu dosyayı TEKRAR çalıştırın.)',
      (SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id');
  END IF;

  FOREACH k IN ARRAY ARRAY['id','email','full_name','role','avatar',
                            'approval_status','is_founder','theme',
                            'approved_at','created_at','updated_at']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name = k
    ) THEN
      eksikler := eksikler || k || ', ';
    END IF;
  END LOOP;

  IF length(eksikler) > 0 THEN
    RAISE NOTICE 'profiles tablosunda eksik kolonlar bulundu, eklenecek: %', eksikler;
  ELSE
    RAISE NOTICE 'profiles tablosunda beklenen tum kolonlar zaten mevcut.';
  END IF;
END
$$;

-- 1c. Eksik kolonları ekle (var olanlara DOKUNMAZ).
--     NOT: Kolon yeni eklenirken verilen DEFAULT mevcut satırlara da
--     uygulanır (PostgreSQL 11+ davranışı). Bu yüzden eski satırlar
--     approval_status = 'pending' ile başlar; kurucu hesaplar migration
--     script'i (scripts/migrate_users_to_supabase.mjs) tarafından
--     'approved' olarak yazılır.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'Montaj Ekibi';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_founder boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT 'dark';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();


-- ======================================================================
-- BÖLÜM 2: PROFILES FONKSİYONLARI (kolonlar yukarıda garanti eklendi)
--   plpgsql gövdesi CREATE anında kolon adlarını doğrulamaz; ayrıca her
--   fonksiyon baktığı kolonların varlığını önce kontrol eder ve kolon
--   yoksa hata fırlatmaz (güvenli değerle devam eder).
-- ======================================================================

-- 2a. Yönetici kontrol fonksiyonu (RLS politikalarında kullanılır).
--     SECURITY DEFINER: politika sorgusunun özyinelemeli RLS değerlendir-
--     mesine düşmesini engeller.
CREATE OR REPLACE FUNCTION public.ewatt_is_profile_manager() RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Tablo yoksa yönetici yoktur (hata verme).
  IF to_regclass('public.profiles') IS NULL THEN
    RETURN false;
  END IF;

  -- Bu fonksiyonun baktığı kolonlar tabloda eksikse (eski/farklı şema)
  -- "yönetici değil" diye dön; hata fırlatıp çağıran sorguyu bozma.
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
      AND (is_founder OR role IN ('Yönetici', 'Müdür'))
  );
END;
$$;

-- 2b. auth.users -> profiles senkronizasyonu:
--     - Yeni kayıt (signUp) olduğunda otomatik "pending" profil satırı açar.
--     - E-posta değişince profiles.email alanını günceller.
--     - Kendi kendine kayıt yolundan 'Yönetici' unvanı veya kurucu bayrağı
--       alınamaz (rol CASE ile sanitize edilir).
--     - ON CONFLICT yerine varlık kontrolü: eski tabloda id için UNIQUE
--       kısıt olmayabilir, ON CONFLICT (id) o durumda hata verirdi.
CREATE OR REPLACE FUNCTION public.ewatt_sync_auth_user_to_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- (Savunmacı) Tablo yoksa kullanıcı oluşturmayı BLOKLAMA, sadece geç.
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'on_auth_user_sync: profiles tablosu yok; profil satiri olusturulmadi.';
    RETURN NEW;
  END IF;

  -- (Savunmacı) Gerekli kolonlar eksikse yine BLOKLAMA, sadece geç.
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name IN ('id', 'email', 'full_name', 'role', 'avatar',
                            'approval_status', 'is_founder')) < 7 THEN
    RAISE NOTICE 'on_auth_user_sync: profiles kolonlari eksik; profil satiri olusturulmadi.';
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id) THEN
    UPDATE public.profiles SET email = NEW.email WHERE id = NEW.id;
  ELSE
    INSERT INTO public.profiles (id, email, full_name, role, avatar, approval_status, is_founder)
    VALUES (
      NEW.id,
      NEW.email,
      COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
      CASE
        WHEN COALESCE(NEW.raw_user_meta_data->>'role', 'Montaj Ekibi') IN ('Montaj Ekibi', 'Müdür', 'dizgi')
          THEN COALESCE(NEW.raw_user_meta_data->>'role', 'Montaj Ekibi')
        ELSE 'Montaj Ekibi'
      END,
      NEW.raw_user_meta_data->>'avatar',
      'pending',
      false
    );
  END IF;
  RETURN NEW;
END;
$$;

-- 2c. auth.users -> profiles senkronizasyon TETİKLEYİCİSİ.
DROP TRIGGER IF EXISTS on_auth_user_sync ON auth.users;
CREATE TRIGGER on_auth_user_sync
AFTER INSERT OR UPDATE OF email ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.ewatt_sync_auth_user_to_profile();

-- 2d. Ayrıcalık yükseltme koruması: normal kullanıcı kendi satırında bile
--     rol / onay durumu / kurucu bayrağını değiştiremez; yalnızca
--     yöneticiler değiştirebilir.
CREATE OR REPLACE FUNCTION public.ewatt_profiles_guard_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Servis rolü (migration script) ve sunucu içi işlemler (SQL Editor /
  -- GoTrue) serbesttir.
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- (Savunmacı) Korunacak kolonlar bu tabloda yoksa guard sessizce devre
  -- dışı kalır (koruyacak bir şey yoktur); güncellemeyi bloklama.
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'profiles'
        AND column_name IN ('id', 'role', 'approval_status', 'is_founder')) < 4 THEN
    RETURN NEW;
  END IF;

  -- Yöneticiler (kurucu, Yönetici, Müdür) tüm satırları güncelleyebilir.
  IF public.ewatt_is_profile_manager() THEN
    RETURN NEW;
  END IF;

  -- Normal kullanıcı yalnızca kendi satırını güncelleyebilir.
  IF NEW.id <> auth.uid() THEN
    RAISE EXCEPTION 'Sadece kendi profilinizi güncelleyebilirsiniz';
  END IF;

  -- ... ve rol / onay durumu / kurucu bayrağını değiştiremez.
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.is_founder IS DISTINCT FROM OLD.is_founder THEN
    RAISE EXCEPTION 'Rol, onay durumu veya kurucu bayrağı değiştirilemez';
  END IF;

  RETURN NEW;
END;
$$;


-- ======================================================================
-- BÖLÜM 3: PROFILES RLS + TETİKLEYİCİ + POLİTİKALAR
--   Tam Supabase Auth geçişi: rol / onay durumu / görünen ad / avatar
--   burada tutulur. auth.users tarafında SADECE e-posta + şifre + uid
--   bulunur. profiles.id = auth.users.id.
-- ======================================================================
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE NOTICE 'ATLANDI: "profiles" tablosu bulunamadi.';
    RETURN;
  END IF;

  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

  -- Eski politikaları temizle (tekrar çalıştırmada çakışma olmasın)
  DROP POLICY IF EXISTS "Anon ve Yetkisiz Erişim Engeli - profiles" ON public.profiles;
  DROP POLICY IF EXISTS "Onaylı Ekip Erişimi - profiles" ON public.profiles;
  DROP POLICY IF EXISTS "Kullanıcı Profilleri Erişimi - profiles" ON public.profiles;
  DROP POLICY IF EXISTS "Kendi Profili Görüntüleme - profiles" ON public.profiles;
  DROP POLICY IF EXISTS "Kayıt Oluşturma - profiles" ON public.profiles;
  DROP POLICY IF EXISTS "Profil Güncelleme - profiles" ON public.profiles;
  DROP POLICY IF EXISTS "Yönetici Silmesi - profiles" ON public.profiles;

  DROP TRIGGER IF EXISTS ewatt_profiles_guard ON public.profiles;
  CREATE TRIGGER ewatt_profiles_guard BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.ewatt_profiles_guard_update();

  -- OKUMA: kullanıcı kendi satırını; yöneticiler tüm satırları.
  CREATE POLICY "Kendi Profili Görüntüleme - profiles"
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.ewatt_is_profile_manager());

  -- EKLEME: yedek güvence (asıl profil oluşturucu 2b'deki tetikleyicidir;
  --     SECURITY DEFINER olduğu için RLS'ye takılmaz).
  CREATE POLICY "Kayıt Oluşturma - profiles"
    ON public.profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (
      id = auth.uid()
      AND approval_status = 'pending'
      AND is_founder = false
      AND role IN ('Montaj Ekibi', 'Müdür', 'dizgi')
    );

  -- GÜNCELLEME: yönetici tüm satırları; kullanıcı kendi satırını
  -- (2d tetikleyicisi rol / onay / kurucu değişikliklerini engeller).
  CREATE POLICY "Profil Güncelleme - profiles"
    ON public.profiles
    FOR UPDATE
    TO authenticated
    USING (id = auth.uid() OR public.ewatt_is_profile_manager())
    WITH CHECK (id = auth.uid() OR public.ewatt_is_profile_manager());

  -- SİLME: yalnızca yöneticiler (profiles satırı silinince kullanıcı
  -- artık giriş yapamaz; auth kaydı kalır).
  CREATE POLICY "Yönetici Silmesi - profiles"
    ON public.profiles
    FOR DELETE
    TO authenticated
    USING (public.ewatt_is_profile_manager());

  RAISE NOTICE 'profiles: RLS + yonetici politikalari uygulandi.';
END
$$;


-- ======================================================================
-- BÖLÜM 4: JOBS (SİPARİŞLER & MONTAJ İŞLERİ) - GÜVENLİK
--   RLS açık; sadece giriş yapan okur; ekleyen kişi kendi adına insert
--   eder; sadece satırın sahibi (owner_id = auth.uid()) update/delete yapar.
-- ======================================================================
DO $$
BEGIN
  -- Tablo yoksa bu bölümü atla (hata verip durma)
  IF to_regclass('public.jobs') IS NULL THEN
    RAISE NOTICE 'ATLANDI: "jobs" tablosu bu projede yok.';
    RETURN;
  END IF;

  -- 4a. RLS'i etkinleştir (zaten açıksa zararsızdır)
  ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

  -- 4b. Eski politikaları temizle (tekrar çalıştırmada çakışma olmasın)
  DROP POLICY IF EXISTS "Anon ve Yetkisiz Erişim Engeli - jobs" ON public.jobs;
  DROP POLICY IF EXISTS "Onaylı Ekip Erişimi - jobs" ON public.jobs;
  DROP POLICY IF EXISTS "Onaylı Ekip Tam Erişim - jobs" ON public.jobs;
  DROP POLICY IF EXISTS "Giriş Yapan Okuyabilir - jobs" ON public.jobs;
  DROP POLICY IF EXISTS "Ekleyen Kişi Ekleyebilir - jobs" ON public.jobs;
  DROP POLICY IF EXISTS "Sadece Sahibi Güncelleyebilir - jobs" ON public.jobs;
  DROP POLICY IF EXISTS "Sadece Sahibi Silebilir - jobs" ON public.jobs;

  -- 4c. Sahiplik kolonları (yoksa eklenir)
  --     owner_id        -> Satırın sahibi (Supabase auth uid'si). RLS bunu kullanır.
  --     created_by_id   -> Ekleyen kullanıcının auth uid'si (arayüzde karşılaştırılır).
  --     created_by_name -> Ekleyen kullanıcının görünen adı (arayüzde gösterilir).
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS owner_id uuid;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS created_by_id uuid;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS created_by_name text;

  -- 4d. Eski kayıtlarda owner_id boşsa created_by_id'den doldurmaya çalış.
  --     (İlk çalıştırmada created_by_id yeni eklendiği için boştur; zararsızdır.
  --      owner_id NULL kalan eski kayıtları SQL Editor'den elle atayabilirsiniz.)
  UPDATE public.jobs
  SET owner_id = created_by_id
  WHERE owner_id IS NULL AND created_by_id IS NOT NULL;

  -- 4e. RLS sahiplik kontrolleri için performans index'i
  CREATE INDEX IF NOT EXISTS idx_jobs_owner_id ON public.jobs (owner_id);

  -- 4f. OKUMA: Sadece giriş yapmış (authenticated) kullanıcılar.
  --     Giriş yapmamış (anon) kimse jobs verisini okuyamaz.
  CREATE POLICY "Giriş Yapan Okuyabilir - jobs"
    ON public.jobs
    FOR SELECT
    TO authenticated
    USING (true);

  -- 4g. EKLEME: Kaydın owner_id'si mutlaka kendi auth.uid() değerine eşit
  --     olmalıdır (başkası adına sipariş eklenemez).
  CREATE POLICY "Ekleyen Kişi Ekleyebilir - jobs"
    ON public.jobs
    FOR INSERT
    TO authenticated
    WITH CHECK (owner_id = auth.uid());

  -- 4h. GÜNCELLEME: Sadece satırın sahibi. WITH CHECK, güncelleme sonrası
  --     sahipliğin başkasına aktarılmasını da engeller.
  CREATE POLICY "Sadece Sahibi Güncelleyebilir - jobs"
    ON public.jobs
    FOR UPDATE
    TO authenticated
    USING (owner_id = auth.uid())
    WITH CHECK (owner_id = auth.uid());

  -- 4i. SİLME: Sadece satırın sahibi.
  CREATE POLICY "Sadece Sahibi Silebilir - jobs"
    ON public.jobs
    FOR DELETE
    TO authenticated
    USING (owner_id = auth.uid());

  RAISE NOTICE 'jobs: RLS + sahiplik politikalari uygulandi.';
END
$$;


-- ======================================================================
-- BÖLÜM 5: CUSTOMERS (MÜŞTERİLER) - MEVCUT ERİŞİMİ KORU / ONAR
--   Bilinçli karar: anon erişim AÇIK kalır (link ile gelen müşteriler
--   giriş yapmadan cihaz takibini okur). Önceki başarısız deneme bu
--   tabloda RLS'yi açıp politikaları silmiş olabilir; bu bölüm mevcut
--   açık erişimi geri kurar. Tablo yoksa sessizce atlanır.
-- ======================================================================
DO $$
BEGIN
  IF to_regclass('public.customers') IS NULL THEN
    RAISE NOTICE 'ATLANDI: "customers" tablosu bu projede yok.';
    RETURN;
  END IF;

  ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS "Anon ve Yetkisiz Erişim Engeli - customers" ON public.customers;
  DROP POLICY IF EXISTS "Onaylı Ekip Erişimi - customers" ON public.customers;
  DROP POLICY IF EXISTS "Onaylı Ekip Tam Erişim - customers" ON public.customers;

  CREATE POLICY "Onaylı Ekip Tam Erişim - customers"
    ON public.customers
    FOR ALL
    USING (auth.role() = 'authenticated' OR auth.role() = 'anon')
    WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'anon');

  RAISE NOTICE 'customers: mevcut acik erisim politikasi kuruldu.';
END
$$;


-- ======================================================================
-- BÖLÜM 6: DEVICES (CİHAZLAR) - MEVCUT ERİŞİMİ KORU / ONAR
--   customers ile aynı mantık: anon erişim açık kalır (bilinçli karar).
-- ======================================================================
DO $$
BEGIN
  IF to_regclass('public.devices') IS NULL THEN
    RAISE NOTICE 'ATLANDI: "devices" tablosu bu projede yok.';
    RETURN;
  END IF;

  ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS "Anon ve Yetkisiz Erişim Engeli - devices" ON public.devices;
  DROP POLICY IF EXISTS "Onaylı Ekip Erişimi - devices" ON public.devices;
  DROP POLICY IF EXISTS "Onaylı Ekip Tam Erişim - devices" ON public.devices;

  CREATE POLICY "Onaylı Ekip Tam Erişim - devices"
    ON public.devices
    FOR ALL
    USING (auth.role() = 'authenticated' OR auth.role() = 'anon')
    WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'anon');

  RAISE NOTICE 'devices: mevcut acik erisim politikasi kuruldu.';
END
$$;


-- ======================================================================
-- BÖLÜM 7: DEVICE_PRICES (FİYAT TABLOSU)
--   Bu projede tablo ŞU AN YOK -> bölüm otomatik ATLANIR (NOTICE verir,
--   hata vermez). İleride tablo eklenirse bu dosyayı tekrar çalıştırdığı-
--   nızda politika uygulanır.
-- ======================================================================
DO $$
BEGIN
  IF to_regclass('public.device_prices') IS NULL THEN
    RAISE NOTICE 'ATLANDI: "device_prices" tablosu bu projede yok (politika yazilmadi).';
    RETURN;
  END IF;

  ALTER TABLE public.device_prices ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS "Anon ve Yetkisiz Erişim Engeli - device_prices" ON public.device_prices;
  DROP POLICY IF EXISTS "Onaylı Ekip Erişimi - device_prices" ON public.device_prices;
  DROP POLICY IF EXISTS "Onaylı Ekip Tam Erişim - device_prices" ON public.device_prices;

  CREATE POLICY "Onaylı Ekip Tam Erişim - device_prices"
    ON public.device_prices
    FOR ALL
    USING (auth.role() = 'authenticated' OR auth.role() = 'anon')
    WITH CHECK (auth.role() = 'authenticated' OR auth.role() = 'anon');

  RAISE NOTICE 'device_prices: mevcut acik erisim politikasi kuruldu.';
END
$$;


-- ======================================================================
-- DOĞRULAMA (isteğe bağlı — SQL Editor'de ayrı sorgular olarak çalıştırın)
--
-- 1) Politika listesi (jobs ve profiles için 4'er politika beklenir):
--      SELECT schemaname, tablename, policyname, cmd
--      FROM pg_policies
--      WHERE schemaname = 'public' AND tablename IN ('jobs', 'profiles')
--      ORDER BY tablename, policyname;
--
-- 2) RLS açık mı? (relrowsecurity = true olmalı):
--      SELECT relname, relrowsecurity FROM pg_class
--      WHERE relname IN ('jobs', 'profiles', 'customers', 'devices');
--
-- 3) profiles kolonları (11 kolonun tamamı görünmeli):
--      SELECT column_name, data_type, is_nullable, column_default
--      FROM information_schema.columns
--      WHERE table_schema = 'public' AND table_name = 'profiles'
--      ORDER BY ordinal_position;
--
-- 4) profiles içindeki satırlar: eski denemelerden kalma, gerçek
--    kullanıcıya ait OLMAYAN satırlar (id'si auth.users'ta karşılığı
--    olmayanlar) burada görünür; bunları yönetici panelinden veya SQL
--    Editor'den silebilirsiniz:
--      SELECT id, email, full_name, role, approval_status, is_founder
--      FROM public.profiles
--      ORDER BY created_at DESC;
--
--    (İsteğe bağlı temizlik — SQL Editor postgres olarak çalıştığı için
--     RLS'ye takılmaz; sadece emin olduğunuzda çalıştırın:)
--      DELETE FROM public.profiles p
--      WHERE p.id IS NULL
--         OR NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = p.id);
-- ======================================================================
