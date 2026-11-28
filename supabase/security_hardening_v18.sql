-- ============================================================================
-- EWATT GÜVENLİK SERTLEŞTİRME — v18
-- ============================================================================
-- Bu dosya Supabase SQL Editor'de çalıştırılmalıdır.
--
-- Kurallar:
--   1) Anon kullanıcı hiçbir iç tabloyu doğrudan okuyamaz / yazamaz.
--   2) İç tabloları yalnızca onaylı (approved) authenticate kullanıcı okur.
--   3) Tüm yazma / silme işlemleri yalnızca admin rolüne açıktır.
--      (Kendi tercihleri, aşağıdaki sınırlı SECURITY DEFINER RPC ile güncellenir.)
--   4) ?track=... ve ?dizgi=... tek tokenlı sayfalar yalnızca
--      SECURITY DEFINER RPC'ler üzerinden çalışır; tabloya doğrudan erişim yoktur.
--   5) badralbadralmahmoud2003@gmail.com hiçbir admin kontrolünde admin sayılmaz.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Ortak yetki yardımcıları (RLS politikaları için)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ewatt_is_approved_user()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.approval_status = 'approved'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.ewatt_is_admin_user()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- service_role (sunucu / migration) JWT'de kullanıcı ID'si olmayabilir;
  -- internal RPC'leri çalıştırabilmesi için katı admin kapısından geçirilir.
  IF auth.role() = 'service_role' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.approval_status = 'approved'
       AND lower(coalesce(p.email, '')) <> 'badralbadralmahmoud2003@gmail.com'
       AND (
            lower(coalesce(p.role, '')) = 'admin'
         OR lower(coalesce(p.role, '')) IN ('yönetici', 'müdür')
         OR coalesce(p.is_founder, false) = true
       )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_is_approved_user() FROM public, anon;
REVOKE ALL ON FUNCTION public.ewatt_is_admin_user() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ewatt_is_approved_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ewatt_is_admin_user() TO authenticated, service_role;

-- Eski profile manager kontrolü de aynı katı kurallara bağlanır; böylece
-- tetikleyiciler ve eski politikalar demote edilen hesabı admin saymaz.
CREATE OR REPLACE FUNCTION public.ewatt_is_profile_manager()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.ewatt_is_admin_user();
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_is_profile_manager() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ewatt_is_profile_manager() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2) Kendi profil tercihleri için sınırlı yazma RPC'si
--    Rol / onay durumu / kurucu bayrağı bu RPC ile DEĞİŞTİRİLEMEZ.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ewatt_update_own_profile_prefs(
  p_full_name text DEFAULT NULL,
  p_avatar text DEFAULT NULL,
  p_theme text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.ewatt_is_approved_user() THEN
    RAISE EXCEPTION 'Bu işlem için onaylı oturum gereklidir.';
  END IF;

  UPDATE public.profiles p
     SET full_name = CASE
                       WHEN p_full_name IS NULL THEN p.full_name
                       ELSE nullif(btrim(p_full_name), '')
                     END,
         avatar = CASE WHEN p_avatar IS NULL THEN p.avatar ELSE p_avatar END,
         theme = CASE
                   WHEN p_theme IS NULL THEN p.theme
                   ELSE nullif(btrim(p_theme), '')
                 END,
         updated_at = now()
   WHERE p.id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil bulunamadı.';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_update_own_profile_prefs(text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ewatt_update_own_profile_prefs(text, text, text)
  TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3) HERKESE AÇIK MÜŞTERİ TAKİP RPC'si (?track=KOD)
--    Salt okunur, yalnızca takip kodu bilen tarafça çağrılabilir.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ewatt_public_track_get(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cihaz jsonb;
  v_musteri jsonb;
BEGIN
  IF p_code IS NULL OR btrim(p_code) = '' THEN
    RAISE EXCEPTION 'Takip kodu geçersiz.';
  END IF;

  SELECT to_jsonb(d)
    INTO v_cihaz
    FROM public.devices d
   WHERE upper(btrim(coalesce(d.takip_no, ''))) = upper(btrim(p_code))
   LIMIT 1;

  IF v_cihaz IS NULL THEN
    RAISE EXCEPTION 'Cihaz kaydı bulunamadı.';
  END IF;

  SELECT to_jsonb(c)
    INTO v_musteri
    FROM public.customers c
   WHERE c.id::text = v_cihaz->>'customer_id'
   LIMIT 1;

  -- Yalnızca takip ekranının ihtiyaç duyduğu alanlar döndürülür.
  RETURN jsonb_build_object(
    'id', v_cihaz->'id',
    'takip_no', v_cihaz->'takip_no',
    'cihaz_adi', v_cihaz->'cihaz_adi',
    'marka_model', v_cihaz->'marka_model',
    'seri_no', v_cihaz->'seri_no',
    'ariza', v_cihaz->'ariza',
    'yapilan_islem', v_cihaz->'yapilan_islem',
    'teknisyen', v_cihaz->'teknisyen',
    'technician', v_cihaz->'technician',
    'garanti_durumu', v_cihaz->'garanti_durumu',
    'durum', v_cihaz->'durum',
    'created_at', v_cihaz->'created_at',
    'teslim_tarihi', v_cihaz->'teslim_tarihi',
    'received_at', v_cihaz->'received_at',
    'shipping_carrier', v_cihaz->'shipping_carrier',
    'tracking_number', v_cihaz->'tracking_number',
    'shipped_at', v_cihaz->'shipped_at',
    'kargo_firmasi', v_cihaz->'kargo_firmasi',
    'kargo_takip_no', v_cihaz->'kargo_takip_no',
    'customers', coalesce(v_musteri, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_public_track_get(text) FROM public;
GRANT EXECUTE ON FUNCTION public.ewatt_public_track_get(text) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4) QC onayının sunucu tarafında da ADMIN kontrolü (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.stok_dizgi_qc_onayla(
  p_id uuid,
  p_saglam integer,
  p_hatali integer DEFAULT 0,
  p_not text DEFAULT NULL,
  p_yapan text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kayit public.stok_kart_dizgi%rowtype;
  v_yapan text := nullif(btrim(coalesce(p_yapan, '')), '');
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
BEGIN
  IF NOT public.ewatt_is_admin_user() THEN
    RAISE EXCEPTION 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  END IF;

  SELECT * INTO v_kayit
    FROM public.stok_kart_dizgi
   WHERE id = p_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dizgi iş paketi bulunamadı.';
  END IF;

  IF v_kayit.durum <> 'ewatt_devredildi' THEN
    RAISE EXCEPTION 'Bu iş kalite kontrol onayı için hazır değil.';
  END IF;

  IF p_saglam IS NULL OR p_saglam <= 0 THEN
    RAISE EXCEPTION 'Sağlam adet 0''dan büyük olmalıdır.';
  END IF;

  IF p_hatali IS NULL OR p_hatali < 0 THEN
    RAISE EXCEPTION 'Hatalı adet negatif olamaz.';
  END IF;

  IF p_saglam + p_hatali > v_kayit.adet THEN
    RAISE EXCEPTION 'Sağlam + hatalı adet, emir adedini aşamaz.';
  END IF;

  PERFORM public.stok_hareket_ekle(v_kayit.part_id, p_saglam, 'giris', v_yapan);

  UPDATE public.stok_kart_dizgi
     SET durum = 'stok_onaylandi',
         saglam_adet = p_saglam,
         hatali_adet = p_hatali,
         qc_notu = v_not,
         qc_yapan = v_yapan,
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', 'stok_onaylandi',
             'not', v_not,
             'yapan', v_yapan
           )
         ),
         completed_at = now(),
         updated_at = now()
   WHERE id = v_kayit.id;

  RETURN jsonb_build_object(
    'id', v_kayit.id,
    'durum', 'stok_onaylandi',
    'saglam_adet', p_saglam,
    'hatali_adet', p_hatali
  );
END;
$$;

REVOKE ALL ON FUNCTION public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  TO authenticated, service_role;

-- Public dizgi süreci linki anon çalışmaya devam eder; oturumlu non-admin kullanıcı
-- aynı RPC'yi kullanarak içeriden yazma yapamaz.
CREATE OR REPLACE FUNCTION public.stok_dizgi_public_update(
  p_token text,
  p_durum text,
  p_not text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kayit public.stok_kart_dizgi%rowtype;
  v_mevcut_sira integer;
  v_hedef_sira integer;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
BEGIN
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'Takip linki geçersiz.';
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.ewatt_is_admin_user() THEN
    RAISE EXCEPTION 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  END IF;

  SELECT * INTO v_kayit
    FROM public.stok_kart_dizgi
   WHERE public_token = btrim(p_token)
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Takip linki geçersiz.';
  END IF;

  IF public.stok_dizgi_asama_sirasi(v_kayit.durum) >= 5 THEN
    RAISE EXCEPTION 'Dizgi tamamlandı ve EWatt Şarj Montaj Ekibine devredildi. Bu link salt okunur.';
  END IF;

  IF p_durum NOT IN (
    'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi',
    'dip_diziliyor', 'ewatt_devredildi'
  ) THEN
    RAISE EXCEPTION 'Bu aşama dış linkten değiştirilemez: %', coalesce(p_durum, 'boş');
  END IF;

  v_mevcut_sira := public.stok_dizgi_asama_sirasi(v_kayit.durum);
  v_hedef_sira := public.stok_dizgi_asama_sirasi(p_durum);

  IF v_hedef_sira = v_mevcut_sira THEN
    RETURN public.stok_dizgi_public_get(btrim(p_token));
  END IF;

  IF v_mevcut_sira >= 3 AND v_hedef_sira <= 2 THEN
    RAISE EXCEPTION 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  END IF;

  IF v_hedef_sira <> v_mevcut_sira + 1 THEN
    RAISE EXCEPTION 'Aşamalar sırayla ilerletilmelidir.';
  END IF;

  UPDATE public.stok_kart_dizgi
     SET durum = p_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', p_durum,
             'not', v_not,
             'yapan', coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci')
           )
         ),
         completed_at = CASE WHEN p_durum = 'ewatt_devredildi' THEN now() ELSE v_kayit.completed_at END,
         updated_at = now()
   WHERE id = v_kayit.id;

  RETURN public.stok_dizgi_public_get(btrim(p_token));
END;
$$;

-- Kart Dizgi public RPC'leri korunur (doğrudan tablo erişimi yok).
REVOKE ALL ON FUNCTION public.stok_dizgi_public_get(text) FROM public;
GRANT EXECUTE ON FUNCTION public.stok_dizgi_public_get(text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.stok_dizgi_public_update(text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.stok_dizgi_public_update(text, text, text)
  TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.stok_dizgi_asama_sirasi(text) FROM public;
GRANT EXECUTE ON FUNCTION public.stok_dizgi_asama_sirasi(text) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4b) STOK RPC'LERİ: SECURITY DEFINER çağrılarında da admin kapısı
-- ----------------------------------------------------------------------------
-- Tablo RLS'i doğrudan DML'i engeller; fakat SECURITY DEFINER fonksiyonlar
-- RLS'i atlar. Bu yüzden mutasyon RPC'leri admin kontrolü yapan ince bir
-- sarmalayıcıya alınır. Orijinal gövde `_ewatt_v18_internal` adına taşınır ve
-- yalnızca service_role tarafından doğrudan çağrılabilir.
DO $$
DECLARE
  fn text;
  rec record;
  v_internal text;
  v_call_args text;
  i integer;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'stok_next_serial',
    'stok_next_fis_no',
    'stok_uretim_kaydet',
    'stok_uretim_kaydet_v2',
    'stok_hareket_ekle',
    'stok_parca_satis_kaydet',
    'stok_seri_ata_ve_cikis',
    'stok_hazir_cihaz_cikis',
    'stok_hazir_cihaz_toplu_cikis',
    'stok_musteri_cihaz_cikis',
    'stok_toplu_uretim_kaydet',
    'stok_duzeltme_yap',
    'stok_next_dizgi_kodu'
  ]
  LOOP
    FOR rec IN
      SELECT p.oid,
             p.proargtypes,
             p.pronargs,
             pg_get_function_arguments(p.oid) AS args,
             pg_get_function_identity_arguments(p.oid) AS identity_args,
             pg_get_function_result(p.oid) AS result
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = fn
         AND p.prokind = 'f'
    LOOP
      v_internal := fn || '_ewatt_v18_internal';

      IF NOT EXISTS (
        SELECT 1
          FROM pg_proc pi
          JOIN pg_namespace ni ON ni.oid = pi.pronamespace
         WHERE ni.nspname = 'public'
           AND pi.proname = v_internal
           AND pi.proargtypes = rec.proargtypes
      ) THEN
        EXECUTE format(
          'ALTER FUNCTION public.%I(%s) RENAME TO %I',
          fn, rec.identity_args, v_internal
        );
      END IF;

      v_call_args := '';
      FOR i IN 1..rec.pronargs LOOP
        IF i > 1 THEN
          v_call_args := v_call_args || ', ';
        END IF;
        v_call_args := v_call_args || '$' || i;
      END LOOP;

      EXECUTE format(
        'CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s ' ||
        'LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $ewatt_v18$ ' ||
        'BEGIN ' ||
        '  IF NOT public.ewatt_is_admin_user() THEN ' ||
        '    RAISE EXCEPTION ''Bu işlem için yalnızca admin yetkisi gereklidir.''; ' ||
        '  END IF; ' ||
        '  RETURN public.%I(%s); ' ||
        'END; $ewatt_v18$',
        fn, rec.args, rec.result, v_internal, v_call_args
      );

      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',
        fn, rec.identity_args
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role',
        fn, rec.identity_args
      );

      EXECUTE format(
        'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',
        v_internal, rec.identity_args
      );
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role',
        v_internal, rec.identity_args
      );
    END LOOP;
  END LOOP;
END
$$;

-- ----------------------------------------------------------------------------
-- 5) Tablo RLS: stok_*, jobs, devices, customers, device_prices, hareketler
--    - anon: hiçbir doğrudan yetki yok
--    - authenticated: SELECT yalnızca onaylıysa
--    - INSERT / UPDATE / DELETE: yalnızca admin
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'stok_parts', 'stok_models', 'stok_bom', 'stok_koli_tipleri',
    'stok_seri_sayac', 'stok_cihazlar', 'stok_islemler',
    'stok_islem_kalemleri', 'stok_hareketler', 'stok_kart_dizgi',
    'jobs', 'devices', 'customers', 'device_prices',
    'stock_movements', 'device_movements'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

    FOR pol IN
      SELECT policyname
        FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
    END LOOP;

    EXECUTE format('REVOKE ALL ON public.%I FROM anon, public', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', t);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.ewatt_is_approved_user())',
      'ewatt_v18_read_' || t, t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.ewatt_is_admin_user())',
      'ewatt_v18_insert_' || t, t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.ewatt_is_admin_user()) WITH CHECK (public.ewatt_is_admin_user())',
      'ewatt_v18_update_' || t, t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.ewatt_is_admin_user())',
      'ewatt_v18_delete_' || t, t
    );
  END LOOP;
END
$$;

-- ----------------------------------------------------------------------------
-- 5b) Yardımcı tablolar: anon kapalı, onaylı okuma, kontrollü yazma
-- ----------------------------------------------------------------------------

-- Denetim kayıtları: onaylı kullanıcı yazar, yönetici okur/siler.
DO $$
DECLARE
  pol record;
BEGIN
  IF to_regclass('public.audit_logs') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'audit_logs'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.audit_logs', pol.policyname);
  END LOOP;

  REVOKE ALL ON public.audit_logs FROM anon, PUBLIC;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_logs TO authenticated, service_role;

  CREATE POLICY "ewatt_v18_audit_read"
    ON public.audit_logs FOR SELECT TO authenticated
    USING (public.ewatt_is_approved_user());
  CREATE POLICY "ewatt_v18_audit_insert"
    ON public.audit_logs FOR INSERT TO authenticated
    WITH CHECK (public.ewatt_is_approved_user());
  CREATE POLICY "ewatt_v18_audit_update"
    ON public.audit_logs FOR UPDATE TO authenticated
    USING (public.ewatt_is_admin_user())
    WITH CHECK (public.ewatt_is_admin_user());
  CREATE POLICY "ewatt_v18_audit_delete"
    ON public.audit_logs FOR DELETE TO authenticated
    USING (public.ewatt_is_admin_user());
END
$$;

-- Uygulama içi bildirimler: onaylı kullanıcı okur/yazar, yönetici siler.
DO $$
DECLARE
  pol record;
BEGIN
  IF to_regclass('public.bildirimler') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.bildirimler ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'bildirimler'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.bildirimler', pol.policyname);
  END LOOP;

  REVOKE ALL ON public.bildirimler FROM anon, PUBLIC;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.bildirimler TO authenticated, service_role;

  CREATE POLICY "ewatt_v18_bildirim_read"
    ON public.bildirimler FOR SELECT TO authenticated
    USING (public.ewatt_is_approved_user());
  CREATE POLICY "ewatt_v18_bildirim_insert"
    ON public.bildirimler FOR INSERT TO authenticated
    WITH CHECK (public.ewatt_is_approved_user());
  CREATE POLICY "ewatt_v18_bildirim_update"
    ON public.bildirimler FOR UPDATE TO authenticated
    USING (public.ewatt_is_admin_user())
    WITH CHECK (public.ewatt_is_admin_user());
  CREATE POLICY "ewatt_v18_bildirim_delete"
    ON public.bildirimler FOR DELETE TO authenticated
    USING (public.ewatt_is_admin_user());
END
$$;

-- Web Push abonelikleri: onaylı kullanıcı kendi aboneliğini yönetir;
-- gönderim sunucusu onaylı oturum/service_role ile tümünü okur.
DO $$
DECLARE
  pol record;
BEGIN
  IF to_regclass('public.push_subscriptions') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'push_subscriptions'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.push_subscriptions', pol.policyname);
  END LOOP;

  REVOKE ALL ON public.push_subscriptions FROM anon, PUBLIC;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated, service_role;

  CREATE POLICY "ewatt_v18_push_read"
    ON public.push_subscriptions FOR SELECT TO authenticated
    USING (public.ewatt_is_approved_user());
  CREATE POLICY "ewatt_v18_push_insert"
    ON public.push_subscriptions FOR INSERT TO authenticated
    WITH CHECK (
      public.ewatt_is_approved_user()
      AND lower(coalesce(user_email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
    );
  CREATE POLICY "ewatt_v18_push_update"
    ON public.push_subscriptions FOR UPDATE TO authenticated
    USING (
      lower(coalesce(user_email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      OR public.ewatt_is_admin_user()
    )
    WITH CHECK (
      lower(coalesce(user_email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      OR public.ewatt_is_admin_user()
    );
  CREATE POLICY "ewatt_v18_push_delete"
    ON public.push_subscriptions FOR DELETE TO authenticated
    USING (
      lower(coalesce(user_email, '')) = lower(coalesce(auth.jwt()->>'email', ''))
      OR public.ewatt_is_admin_user()
    );
END
$$;

-- ----------------------------------------------------------------------------
-- 6) profiles: onaylı okuma, admin yazma. Kendi profil okuması pending
--    kullanıcının durum ekranını görmesi için korunur.
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  pol record;
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'profiles'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;

  REVOKE ALL ON public.profiles FROM anon, public;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated, service_role;

  CREATE POLICY "ewatt_v18_profiles_select"
    ON public.profiles FOR SELECT TO authenticated
    USING (id = auth.uid() OR public.ewatt_is_approved_user());

  CREATE POLICY "ewatt_v18_profiles_insert"
    ON public.profiles FOR INSERT TO authenticated
    WITH CHECK (public.ewatt_is_admin_user());

  CREATE POLICY "ewatt_v18_profiles_update"
    ON public.profiles FOR UPDATE TO authenticated
    USING (public.ewatt_is_admin_user())
    WITH CHECK (public.ewatt_is_admin_user());

  CREATE POLICY "ewatt_v18_profiles_delete"
    ON public.profiles FOR DELETE TO authenticated
    USING (public.ewatt_is_admin_user());
END
$$;

-- ----------------------------------------------------------------------------
-- 7) Sequence yetkileri (anon kaldırılır, authenticated/service_role kalır)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  s record;
BEGIN
  FOR s IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'
  LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM anon, public', s.sequencename);
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO authenticated, service_role', s.sequencename);
  END LOOP;
END
$$;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- DOĞRULAMA
-- ----------------------------------------------------------------------------
-- Anon doğrudan erişim (0 satır / hata beklenir):
--   select * from public.devices limit 1;
--   select * from public.customers limit 1;
--   select * from public.stok_parts limit 1;
--
-- Public token RPC'leri (anon ile çalışmalı):
--   select public.stok_dizgi_public_get('TOKEN');
--   select public.ewatt_public_track_get('EWT-000001');
-- ============================================================================
