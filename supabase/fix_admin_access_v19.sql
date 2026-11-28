-- ============================================================================
-- EWATT — STOK & ÜRETİM admin erişimi düzeltmesi (v19)
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın (idempotent).
--
-- KAPSAM: Yalnızca `stok_*` tabloları ve stok mutasyon RPC'leri.
-- Genel `public.ewatt_is_admin_user()`, jobs/devices/customers/fiyatlar ve
-- diğer tabloların mevcut RLS yetkileri BİLEREK değiştirilmez.
--
-- Kurallar:
--   * STOK admin = profiles.role (trim/lower) 'admin' VEYA is_founder = true
--                  VEYA e-posta ewattmontaj@gmail.com / aktifses@gmail.com.
--   * badralbadralmahmoud2003@gmail.com hiçbir stok admin kontrolünde admin
--     sayılmaz; rolü 'montaj', is_founder = false kalır.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Yalnızca STOK & ÜRETİM için admin predikatifı
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ewatt_is_stok_admin_user()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- service_role (sunucu / migration) her zaman geçer sayılır.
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
       AND lower(btrim(coalesce(p.email, ''))) <> 'badralbadralmahmoud2003@gmail.com'
       AND (
            lower(btrim(coalesce(p.role, ''))) = 'admin'
         OR coalesce(p.is_founder, false) = true
         OR lower(btrim(coalesce(p.email, ''))) IN (
              'ewattmontaj@gmail.com',
              'aktifses@gmail.com'
            )
       )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ewatt_is_stok_admin_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ewatt_is_stok_admin_user() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2) Profil verilerini STOK admin açısından eşitle
--    (Diğer sekmelerin rol okuma mantığına dokunulmaz.)
-- ----------------------------------------------------------------------------

UPDATE public.profiles
   SET role = 'admin',
       approval_status = 'approved',
       approved_at = COALESCE(approved_at, now()),
       is_founder = true,
       updated_at = now()
 WHERE lower(btrim(coalesce(email, ''))) IN (
   'ewattmontaj@gmail.com',
   'aktifses@gmail.com'
 );

UPDATE public.profiles
   SET role = 'montaj',
       is_founder = false,
       updated_at = now()
 WHERE lower(btrim(coalesce(email, ''))) = 'badralbadralmahmoud2003@gmail.com';

-- ----------------------------------------------------------------------------
-- 3) STOK mutasyon RPC'leri: v18 sarmalayıcılarını stok admin kapısına bağla
--    (public.ewatt_is_admin_user() çağrıları yalnızca bu RPC'lerde değişir.)
-- ----------------------------------------------------------------------------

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

      -- v18 çalıştıysa gövde `_ewatt_v18_internal` fonksiyonundadır.
      IF EXISTS (
        SELECT 1
          FROM pg_proc pi
          JOIN pg_namespace ni ON ni.oid = pi.pronamespace
         WHERE ni.nspname = 'public'
           AND pi.proname = v_internal
           AND pi.proargtypes = rec.proargtypes
      ) THEN
        v_call_args := '';
        FOR i IN 1..rec.pronargs LOOP
          IF i > 1 THEN
            v_call_args := v_call_args || ', ';
          END IF;
          v_call_args := v_call_args || '$' || i;
        END LOOP;

        EXECUTE format(
          'CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s ' ||
          'LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $ewatt_v19$ ' ||
          'BEGIN ' ||
          '  IF NOT public.ewatt_is_stok_admin_user() THEN ' ||
          '    RAISE EXCEPTION ''Bu işlem için yalnızca admin yetkisi gereklidir.''; ' ||
          '  END IF; ' ||
          '  RETURN public.%I(%s); ' ||
          'END; $ewatt_v19$',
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
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- Kart Dizgi QC onayı: kendi gövdesi olan RPC; admin kapısı stok'a özeldir.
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
  IF NOT public.ewatt_is_stok_admin_user() THEN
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
    RAISE EXCEPTION 'Sağlam + hatalı adet, iş paketi adedini aşamaz.';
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

REVOKE ALL ON FUNCTION public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  TO authenticated, service_role;

-- Ortak dizgi linki anon çalışmaya devam eder; oturumlu kullanıcı yalnızca
-- STOK admin ise içeriden yazma yapabilir.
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

  IF auth.uid() IS NOT NULL AND NOT public.ewatt_is_stok_admin_user() THEN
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

REVOKE ALL ON FUNCTION public.stok_dizgi_public_update(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stok_dizgi_public_update(text, text, text)
  TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4) YALNIZCA stok_* tablolarının RLS yazma politikaları
--    Okuma: onaylı kullanıcı. Yazma: yeni stok admin predikatifı.
--    Diğer tabloların (jobs, devices, customers, device_prices vb.) politikaları
--    bu bloktan etkilenmez.
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  t text;
  pol record;
BEGIN
  FOR t IN
    SELECT tablename
      FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename ~ '^stok_'
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
    END IF;

    -- Yalnızca v18/v19 stok politikalarını yeniler; başka politika varsa dokunmaz.
    FOR pol IN
      SELECT policyname
        FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = t
         AND policyname ~ '^ewatt_v1[89]_'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
    END LOOP;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

    EXECUTE format('REVOKE ALL ON public.%I FROM anon, PUBLIC', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', t);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.ewatt_is_approved_user())',
      'ewatt_v19_read_' || t, t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.ewatt_is_stok_admin_user())',
      'ewatt_v19_insert_' || t, t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.ewatt_is_stok_admin_user()) WITH CHECK (public.ewatt_is_stok_admin_user())',
      'ewatt_v19_update_' || t, t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.ewatt_is_stok_admin_user())',
      'ewatt_v19_delete_' || t, t
    );
  END LOOP;
END
$$;

-- ----------------------------------------------------------------------------
-- 5) Doğrulama
-- ----------------------------------------------------------------------------

SELECT email, role, approval_status, is_founder
  FROM public.profiles
 WHERE lower(btrim(coalesce(email, ''))) IN (
   'ewattmontaj@gmail.com',
   'aktifses@gmail.com',
   'badralbadralmahmoud2003@gmail.com'
 )
 ORDER BY email;
