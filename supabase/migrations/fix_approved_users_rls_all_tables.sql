-- EWATT — APPROVED USER RLS POLICIES FOR ALL APPLICATION TABLES
-- -----------------------------------------------------------------------------
-- Purpose:
--   Give approved, authenticated users SELECT + INSERT + UPDATE on every
--   application table, while leaving existing admin/DELETE policies untouched.
--
-- Scan result (repo SQL files) — application tables found:
--   Core:       profiles, jobs, customers, devices, device_prices,
--               stock_movements, device_movements,
--               bildirimler, audit_logs, push_subscriptions
--   Requested:  orders, stok_urunler (not defined in repo SQL; skipped safely
--               if absent in the live database)
--   Stok:       stok_parts, stok_models, stok_bom, stok_koli_tipleri,
--               stok_seri_sayac, stok_cihazlar, stok_islemler,
--               stok_islem_kalemleri, stok_hareketler, stok_kart_dizgi,
--               stok_dizgi_ara_stok, stok_dizgi_ara_stok_hareketler,
--               ewatt_dizgi_portal_feed
--   Kart üretim: kart_modelleri, kart_ara_stok, uretim_partisi,
--               montaj_kart_talebi, hazir_kart_stok, kk_kayit
--
-- Existing policy landscape:
--   - supabase_rls_setup.sql: profiles/jobs ownership policies, open
--     customers/devices/device_prices FOR ALL policies.
--   - supabase_device_prices_setup.sql: device_prices + stock_movements
--     admin/full + team-read/insert policies.
--   - supabase_bildirimler_setup.sql, supabase_audit_logs_setup.sql,
--     supabase/push_subscriptions_setup.sql: helper table policies.
--   - security_hardening_v18.sql: approved SELECT + admin-only INSERT/UPDATE/
--     DELETE on core tables; approved read/admin write on helper tables.
--   - fix_admin_access_v19.sql: all stok_* tables = approved read, stok-admin
--     write.
--   - v20/v21/v24 migrations: approved read + admin write on dizgi/kart tables.
--
-- This migration only ADDS new policies named `ewatt_approved_*`. It does not
-- drop or alter admin policies and does not create/modify DELETE policies.
-- PostgreSQL RLS is row-level only, so a BEFORE UPDATE trigger guards protected
-- columns (identity, ownership, approval/role, audit columns).
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- 1) Column guard function
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ewatt_approved_users_column_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  col text;
  changed_cols text[] := ARRAY[]::text[];
  new_row jsonb := to_jsonb(NEW);
  old_row jsonb := to_jsonb(OLD);

  -- Protected in every table.
  protected_cols text[] := ARRAY[
    'id', 'created_at', 'created_by', 'created_by_id', 'created_by_name',
    'customer_id', 'musteri_id', 'user_id', 'owner_id', 'profile_id',
    'auth_uid', 'role', 'approval_status', 'is_founder', 'approved_at',
    'updated_by', 'updated_by_id'
  ];

  -- Table-specific protected columns. `updated_at` is intentionally NOT
  -- protected because database triggers manage it.
  table_protected jsonb := '{
    "devices": ["takip_no"],
    "jobs": ["owner_id", "created_by_id", "created_by_name"],
    "profiles": ["email", "approved_at"],
    "audit_logs": ["action", "table_name", "record_id", "old_data", "new_data", "created_by_email", "created_by_name"],
    "push_subscriptions": ["endpoint", "user_email"],
    "stock_movements": ["created_by", "created_by_name"],
    "bildirimler": ["created_at"]
  }'::jsonb;

  extra_cols text[] := COALESCE(
    ARRAY(
      SELECT jsonb_array_elements_text(
        COALESCE(table_protected -> TG_TABLE_NAME, '[]'::jsonb)
      )
    ),
    ARRAY[]::text[]
  );
BEGIN
  -- Admin policy remains authoritative; do not narrow admin updates.
  IF public.ewatt_is_admin_user() THEN
    RETURN NEW;
  END IF;

  -- Non-approved users are rejected by the RLS policies below.
  IF NOT public.ewatt_is_approved_user() THEN
    RETURN NEW;
  END IF;

  FOR col IN
    SELECT k.key
    FROM jsonb_object_keys(new_row) AS k(key)
  LOOP
    IF (new_row -> col) IS NOT DISTINCT FROM (old_row -> col) THEN
      CONTINUE;
    END IF;

    IF col = ANY(protected_cols) OR col = ANY(extra_cols) THEN
      changed_cols := changed_cols || col;
    END IF;
  END LOOP;

  IF array_length(changed_cols, 1) > 0 THEN
    RAISE EXCEPTION
      'Bu alanları güncelleme yetkiniz yok (%): %',
      TG_TABLE_NAME,
      array_to_string(changed_cols, ', ')
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_approved_users_column_guard() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ewatt_approved_users_column_guard() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2) Policies + column guard triggers
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
  pol_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    -- Explicitly requested tables
    'devices', 'customers', 'jobs', 'orders', 'stock_movements',
    'stok_urunler', 'profiles',

    -- Other application tables found in the SQL scan
    'device_prices', 'device_movements', 'bildirimler', 'audit_logs',
    'push_subscriptions',

    -- Stok / üretim tabloları
    'stok_parts', 'stok_models', 'stok_bom', 'stok_koli_tipleri',
    'stok_seri_sayac', 'stok_cihazlar', 'stok_islemler',
    'stok_islem_kalemleri', 'stok_hareketler', 'stok_kart_dizgi',
    'stok_dizgi_ara_stok', 'stok_dizgi_ara_stok_hareketler',
    'ewatt_dizgi_portal_feed',

    -- Kart üretim tabloları
    'kart_modelleri', 'kart_ara_stok', 'uretim_partisi',
    'montaj_kart_talebi', 'hazir_kart_stok', 'kk_kayit'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'ATLANDI (tablo yok): public.%', t;
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

    -- RLS policies need table privileges too. DELETE is intentionally omitted.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);

    -- SELECT
    pol_name := 'ewatt_approved_select_' || t;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.ewatt_is_approved_user())',
      pol_name, t
    );

    -- INSERT
    pol_name := 'ewatt_approved_insert_' || t;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.ewatt_is_approved_user())',
      pol_name, t
    );

    -- UPDATE
    pol_name := 'ewatt_approved_update_' || t;
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.ewatt_is_approved_user()) WITH CHECK (public.ewatt_is_approved_user())',
      pol_name, t
    );

    -- Column guard for UPDATE. Trigger names are table-scoped, so the same
    -- trigger name can be reused for every table.
    EXECUTE format('DROP TRIGGER IF EXISTS ewatt_approved_column_guard_trg ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER ewatt_approved_column_guard_trg BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.ewatt_approved_users_column_guard()',
      t
    );
  END LOOP;
END
$$;
