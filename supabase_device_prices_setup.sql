-- ======================================================================
-- EWATT – device_prices + stock_movements kurulumu
-- ======================================================================
-- Supabase Dashboard > SQL Editor'de TEK SEFERDE çalıştırın.
-- Betik idempotenttir: tekrar çalıştırılabilir, mevcut veriyi silmez.
--
-- KAPSAM:
--   1) device_prices  : mevcut "Cihaz Fiyat Tablosu" ekranının beklediği
--                       kolonlar + stok/üretim için device_name, category,
--                       price, stock, unit alanları birlikte.
--   2) stock_movements: tüketim / stok girişi hareketleri (ayrı tablo).
--   3) RLS:
--        - Yönetici / Müdür : device_prices ve stock_movements üzerinde TÜM işlemler
--        - Montaj Ekibi     : device_prices'te SADECE OKUMA
--                             stock_movements'a SADECE 'consumption' ekleyebilir
--                             (fiyat/güncelleme/silme yetkisi YOK)
--   4) Tüketim kaydı girilince device_prices.stock otomatik düşer.
-- ======================================================================


-- ======================================================================
-- 1) YARDIMCI FONKSİYONLAR (RLS politikalarında kullanılır)
-- ======================================================================

-- 1a) Yönetici kontrolü (supabase_rls_setup.sql ile aynı mantık).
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
      AND (is_founder OR role IN ('Yönetici', 'Müdür'))
  );
END;
$$;

-- 1b) Onaylı kullanıcı kontrolü (Montaj Ekibi dahil).
CREATE OR REPLACE FUNCTION public.ewatt_is_approved_user() RETURNS boolean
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
        AND column_name IN ('id', 'approval_status')) < 2 THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND approval_status = 'approved'
  );
END;
$$;


-- ======================================================================
-- 2) DEVICE_PRICES TABLOSU
--    Mevcut uygulama kolonları (src/devicePricesService.ts) korunur;
--    senin istediğin stok alanları da aynı tabloya eklenir.
-- ======================================================================
CREATE TABLE IF NOT EXISTS public.device_prices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  -- --- Mevcut "Cihaz Fiyat Tablosu" ekranının kullandığı kolonlar ---
  image_url            text,
  model_name           text,
  power                text    DEFAULT '22 kW',
  phase_type           text    DEFAULT '3 Faz (Trifaze)',
  socket_type          text    DEFAULT 'Tip-2 Soketli (Kablosuz)',
  retail_price         numeric DEFAULT 0,
  retail_price_excl_tax numeric DEFAULT 0,
  retail_tax_rate      numeric DEFAULT 20,
  dealer_price         numeric DEFAULT 0,
  dealer_price_excl_tax numeric DEFAULT 0,
  dealer_tax_rate      numeric DEFAULT 20,
  stock_status         text    DEFAULT 'Var',

  -- --- Stok / üretim modülü için istenen alanlar ---
  device_name          text    NOT NULL DEFAULT '',
  category             text,
  price                numeric DEFAULT 0,
  stock                int     NOT NULL DEFAULT 0,
  unit                 text    NOT NULL DEFAULT 'Adet',

  updated_at           timestamptz DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- Tablo kısmen varsa eksik kolonları tamamla (mevcut veriye dokunmaz).
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS model_name text;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS power text DEFAULT '22 kW';
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS phase_type text DEFAULT '3 Faz (Trifaze)';
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS socket_type text DEFAULT 'Tip-2 Soketli (Kablosuz)';
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS retail_price numeric DEFAULT 0;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS retail_price_excl_tax numeric DEFAULT 0;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS retail_tax_rate numeric DEFAULT 20;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS dealer_price numeric DEFAULT 0;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS dealer_price_excl_tax numeric DEFAULT 0;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS dealer_tax_rate numeric DEFAULT 20;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS stock_status text DEFAULT 'Var';
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS device_name text NOT NULL DEFAULT '';
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS price numeric DEFAULT 0;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS stock int NOT NULL DEFAULT 0;
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'Adet';
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.device_prices ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();


-- 2a) İki alan grubunu birbiriyle senkron tut:
--     device_name <-> model_name, price <-> retail_price
CREATE OR REPLACE FUNCTION public.ewatt_device_prices_sync() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Ürün adı
  IF COALESCE(NEW.device_name, '') = '' THEN
    NEW.device_name := COALESCE(NULLIF(NEW.model_name, ''), '');
  END IF;
  IF COALESCE(NEW.model_name, '') = '' THEN
    NEW.model_name := NULLIF(NEW.device_name, '');
  END IF;

  -- Fiyat
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.price, 0) = 0 AND COALESCE(NEW.retail_price, 0) <> 0 THEN
      NEW.price := NEW.retail_price;
    ELSIF COALESCE(NEW.retail_price, 0) = 0 AND COALESCE(NEW.price, 0) <> 0 THEN
      NEW.retail_price := NEW.price;
    END IF;
  ELSE
    IF NEW.price IS DISTINCT FROM OLD.price
       AND NEW.retail_price IS NOT DISTINCT FROM OLD.retail_price THEN
      NEW.retail_price := NEW.price;
    ELSIF NEW.retail_price IS DISTINCT FROM OLD.retail_price
       AND NEW.price IS NOT DISTINCT FROM OLD.price THEN
      NEW.price := NEW.retail_price;
    END IF;
  END IF;

  NEW.stock := COALESCE(NEW.stock, 0);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ewatt_device_prices_sync_trg ON public.device_prices;
CREATE TRIGGER ewatt_device_prices_sync_trg
BEFORE INSERT OR UPDATE ON public.device_prices
FOR EACH ROW EXECUTE FUNCTION public.ewatt_device_prices_sync();


-- ======================================================================
-- 3) STOCK_MOVEMENTS TABLOSU (tüketim / stok hareketleri)
--    Montaj Ekibi buraya SADECE 'consumption' ekleyebilir.
-- ======================================================================
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_price_id bigint REFERENCES public.device_prices(id) ON DELETE SET NULL,
  device_name text,
  movement_type text NOT NULL DEFAULT 'consumption'
    CHECK (movement_type IN ('consumption', 'restock', 'adjustment')),
  quantity int NOT NULL DEFAULT 1 CHECK (quantity > 0),
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS device_price_id bigint;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS device_name text;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS movement_type text NOT NULL DEFAULT 'consumption';
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS quantity int NOT NULL DEFAULT 1;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS created_by uuid DEFAULT auth.uid();
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS created_by_name text;
ALTER TABLE public.stock_movements ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- 3a) Tüketim girilince stok düşsün, 'restock' girilince stok artsın.
--     SECURITY DEFINER: Montaj Ekibi'nin device_prices UPDATE yetkisi olmasa da
--     bu tetikleyici stoğu güncelleyebilir.
CREATE OR REPLACE FUNCTION public.ewatt_apply_stock_movement() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.device_price_id IS NOT NULL THEN
    IF NEW.movement_type = 'consumption' THEN
      UPDATE public.device_prices
         SET stock = GREATEST(COALESCE(stock, 0) - NEW.quantity, 0),
             updated_at = now()
       WHERE id = NEW.device_price_id;
    ELSIF NEW.movement_type = 'restock' THEN
      UPDATE public.device_prices
         SET stock = COALESCE(stock, 0) + NEW.quantity,
             updated_at = now()
       WHERE id = NEW.device_price_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ewatt_apply_stock_movement_trg ON public.stock_movements;
CREATE TRIGGER ewatt_apply_stock_movement_trg
AFTER INSERT ON public.stock_movements
FOR EACH ROW EXECUTE FUNCTION public.ewatt_apply_stock_movement();


-- ======================================================================
-- 4) RLS (Row Level Security)
-- ======================================================================
ALTER TABLE public.device_prices   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- Eski politikaları temizle (tekrar çalıştırmada çakışma olmasın)
DROP POLICY IF EXISTS "device_prices: yonetici tam erisim" ON public.device_prices;
DROP POLICY IF EXISTS "device_prices: ekip okur"          ON public.device_prices;
DROP POLICY IF EXISTS "stock_movements: yonetici tam erisim" ON public.stock_movements;
DROP POLICY IF EXISTS "stock_movements: ekip okur"           ON public.stock_movements;
DROP POLICY IF EXISTS "stock_movements: ekip tuketim ekler"  ON public.stock_movements;

-- --- device_prices ---
-- Yönetici / Müdür: SELECT, INSERT, UPDATE, DELETE
CREATE POLICY "device_prices: yonetici tam erisim"
  ON public.device_prices
  FOR ALL
  TO authenticated
  USING (public.ewatt_is_profile_manager())
  WITH CHECK (public.ewatt_is_profile_manager());

-- Montaj Ekibi (ve tüm onaylı kullanıcılar): SADECE OKUMA
CREATE POLICY "device_prices: ekip okur"
  ON public.device_prices
  FOR SELECT
  TO authenticated
  USING (public.ewatt_is_approved_user());

-- --- stock_movements ---
-- Yönetici / Müdür: her türlü hareket (consumption / restock / adjustment)
CREATE POLICY "stock_movements: yonetici tam erisim"
  ON public.stock_movements
  FOR ALL
  TO authenticated
  USING (public.ewatt_is_profile_manager())
  WITH CHECK (public.ewatt_is_profile_manager());

-- Montaj Ekibi: hareketleri okuyabilir
CREATE POLICY "stock_movements: ekip okur"
  ON public.stock_movements
  FOR SELECT
  TO authenticated
  USING (public.ewatt_is_approved_user());

-- Montaj Ekibi: SADECE kendi adına 'consumption' ekleyebilir
CREATE POLICY "stock_movements: ekip tuketim ekler"
  ON public.stock_movements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.ewatt_is_approved_user()
    AND movement_type = 'consumption'
    AND created_by = auth.uid()
  );


-- ======================================================================
-- 5) İZİNLER
--    RLS zaten asıl kısıtı koyar; burada tablo/sequence erişimini açıyoruz.
-- ======================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.device_prices   TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_movements TO authenticated;

-- Sequence adı farklıysa betik durmasın: kimlik kolonunun sequence'ini bulup grant ver.
DO $$
DECLARE
  seq text;
BEGIN
  FOR seq IN
    SELECT pg_get_serial_sequence('public.device_prices', 'id')
    UNION
    SELECT pg_get_serial_sequence('public.stock_movements', 'id')
  LOOP
    IF seq IS NOT NULL THEN
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO authenticated', seq);
    END IF;
  END LOOP;
END;
$$;

-- Anonim (giriş yapmamış) erişimi kapat
REVOKE ALL ON public.device_prices   FROM anon;
REVOKE ALL ON public.stock_movements FROM anon;

-- PostgREST şema önbelleğini yenile (tablo hemen görünsün)
NOTIFY pgrst, 'reload schema';


-- ======================================================================
-- 6) DOĞRULAMA (çalıştırdıktan sonra bu sorguların çıktısını kontrol et)
-- ======================================================================
-- 6a) RLS açık mı? (relrowsecurity = true olmalı)
SELECT relname, relrowsecurity
FROM pg_class
WHERE relname IN ('device_prices', 'stock_movements');

-- 6b) Politikalar (device_prices: 2, stock_movements: 3 beklenir)
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('device_prices', 'stock_movements')
ORDER BY tablename, policyname;

-- 6c) Kolonlar
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'device_prices'
ORDER BY ordinal_position;
