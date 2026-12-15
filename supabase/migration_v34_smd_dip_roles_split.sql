-- supabase/migration_v34_smd_dip_roles_split.sql
-- SMD Atölyesi / DIP Dizgi rol ayrımı (v34)
-- v29 + v33 + v21'den SONRA çalıştırılmalıdır.
--
-- Amaç:
-- 1) profiles.role için CHECK constraint (geçersiz rol atamalarını engelle)
-- 2) SMD Atölyesi kullanıcısı: yalnızca SMD aşamalarını ilerletsin
-- 3) DIP Dizgi kullanıcısı: yalnızca DIP aşamalarını ilerletsin
-- 4) Mevcut 'dizgi' (eski genel atölye) hesabı: hem SMD hem DIP görmeye/ilerletmeye DEVAM ETSİN (geri uyumluluk)
-- 5) Müdür / Yönetici (admin): tüm aşamaları görmeye devam etsin

-- ============================================================================
-- 0) PROFILES TABLOSU: ROL KISITLAMASI (CHECK CONSTRAINT)
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    -- Mevcut constraint varsa sil
    ALTER TABLE public.profiles
      DROP CONSTRAINT IF EXISTS profiles_role_check;

    -- Yeni constraint: izinli roller
    -- Not: 'admin' ve 'montaj' küçük harf (kod içi), 'Müdür'/'Yönetici'/'Montaj Ekibi' görsel etiketlerdir
    -- 'dizgi' eski genel atölye hesabı için korunur (geri uyumluluk)
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_role_check
      CHECK (role IN (
        'Müdür', 'Yönetici', 'Montaj Ekibi',
        'admin', 'montaj', 'dizgi', 'smd', 'dip'
      ));
  END IF;
END $$;

-- ============================================================================
-- 1) YETKİ YARDIMCI FONKSİYONLARI
-- ============================================================================

-- SMD Atölyesi: profiles.role = 'smd' VE approval_status = 'approved'
CREATE OR REPLACE FUNCTION public.ewatt_is_smd_step_user()
RETURNS BOOLEAN
LANGUAGE PLPGSQL
STABLE
SECURITY DEFINER
SET SEARCH_PATH = PUBLIC
AS $$
BEGIN
  IF AUTH.ROLE() = 'SERVICE_ROLE' THEN
    RETURN TRUE;
  END IF;
  IF AUTH.UID() IS NULL OR TO_REGCLASS('PUBLIC.PROFILES') IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM PUBLIC.PROFILES P
     WHERE P.ID = AUTH.UID()
       AND P.APPROVAL_STATUS = 'APPROVED'
       AND LOWER(TRIM(COALESCE(P.ROLE, ''))) = 'SMD'
  );
END;
$$;

REVOKE ALL ON FUNCTION PUBLIC.EWATT_IS_SMD_STEP_USER() FROM PUBLIC, ANON;
GRANT EXECUTE ON FUNCTION PUBLIC.EWATT_IS_SMD_STEP_USER() TO AUTHENTICATED, SERVICE_ROLE;

-- DIP Dizgi: profiles.role = 'dip' VE approval_status = 'approved'
CREATE OR REPLACE FUNCTION PUBLIC.EWATT_IS_DIP_STEP_USER()
RETURNS BOOLEAN
LANGUAGE PLPGSQL
STABLE
SECURITY DEFINER
SET SEARCH_PATH = PUBLIC
AS $$
BEGIN
  IF AUTH.ROLE() = 'SERVICE_ROLE' THEN
    RETURN TRUE;
  END IF;
  IF AUTH.UID() IS NULL OR TO_REGCLASS('PUBLIC.PROFILES') IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM PUBLIC.PROFILES P
     WHERE P.ID = AUTH.UID()
       AND P.APPROVAL_STATUS = 'APPROVED'
       AND LOWER(TRIM(COALESCE(P.ROLE, ''))) = 'DIP'
  );
END;
$$;

REVOKE ALL ON FUNCTION PUBLIC.EWATT_IS_DIP_STEP_USER() FROM PUBLIC, ANON;
GRANT EXECUTE ON FUNCTION PUBLIC.EWATT_IS_DIP_STEP_USER() TO AUTHENTICATED, SERVICE_ROLE;

-- ============================================================================
-- 2) MEVCUT ewatt_is_dizgi_step_user() GÜNCELLEMESİ (GERİ UYUMLULUK)
-- ============================================================================
-- Eski 'dizgi' rolü: hem SMD hem DIP adımlarını ilerletebilsin.
-- Bu fonksiyon v21'de tanımlandı; burada genişletiyoruz.

CREATE OR REPLACE FUNCTION PUBLIC.EWATT_IS_DIZGI_STEP_USER()
RETURNS BOOLEAN
LANGUAGE PLPGSQL
STABLE
SECURITY DEFINER
SET SEARCH_PATH = PUBLIC
AS $$
BEGIN
  IF AUTH.ROLE() = 'SERVICE_ROLE' THEN
    RETURN TRUE;
  END IF;
  IF AUTH.UID() IS NULL OR TO_REGCLASS('PUBLIC.PROFILES') IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM PUBLIC.PROFILES P
     WHERE P.ID = AUTH.UID()
       AND P.APPROVAL_STATUS = 'APPROVED'
       AND LOWER(TRIM(COALESCE(P.ROLE, ''))) IN ('DIZGI', 'SMD', 'DIP')
  );
END;
$$;

REVOKE ALL ON FUNCTION PUBLIC.EWATT_IS_DIZGI_STEP_USER() FROM PUBLIC, ANON;
GRANT EXECUTE ON FUNCTION PUBLIC.EWATT_IS_DIZGI_STEP_USER() TO AUTHENTICATED, SERVICE_ROLE;

-- ============================================================================
-- 3) KAYIT TETİKLEYİCİSİ: smd / dip ROLÜ KABUL ETMELİ
-- ============================================================================
-- stok_schema_v20'deki ewatt_sync_auth_user_to_profile fonksiyonunu güncelliyoruz.

CREATE OR REPLACE FUNCTION PUBLIC.EWATT_SYNC_AUTH_USER_TO_PROFILE() RETURNS TRIGGER
LANGUAGE PLPGSQL
SECURITY DEFINER
SET SEARCH_PATH = PUBLIC
AS $$
BEGIN
  IF TO_REGCLASS('PUBLIC.PROFILES') IS NULL THEN
    RAISE NOTICE 'on_auth_user_sync: profiles tablosu yok; profil satiri olusturulmadi.';
    RETURN NEW;
  END IF;

  IF (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'PUBLIC'
        AND TABLE_NAME = 'PROFILES'
        AND COLUMN_NAME IN ('ID', 'EMAIL', 'FULL_NAME', 'ROLE', 'AVATAR',
                            'APPROVAL_STATUS', 'IS_FOUNDER')) < 7 THEN
    RAISE NOTICE 'on_auth_user_sync: profiles kolonlari eksik; profil satiri olusturulmadi.';
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM PUBLIC.PROFILES WHERE ID = NEW.ID) THEN
    UPDATE PUBLIC.PROFILES SET EMAIL = NEW.EMAIL WHERE ID = NEW.ID;
  ELSE
    INSERT INTO PUBLIC.PROFILES (ID, EMAIL, FULL_NAME, ROLE, AVATAR, APPROVAL_STATUS, IS_FOUNDER)
    VALUES (
      NEW.ID,
      NEW.EMAIL,
      COALESCE(NEW.RAW_USER_META_DATA->>'FULL_NAME', ''),
      CASE
        WHEN UPPER(TRIM(COALESCE(NEW.RAW_USER_META_DATA->>'ROLE', ''))) IN ('MONTAJ EKIBI', 'MÜDÜR', 'DIZGI', 'SMD', 'DIP')
          THEN CASE
            -- Kanonik (küçük harf) rol değerlerini koru; görünen etiketleri aynen sakla.
            WHEN LOWER(TRIM(COALESCE(NEW.RAW_USER_META_DATA->>'ROLE', ''))) IN ('dizgi', 'smd', 'dip')
              THEN LOWER(TRIM(NEW.RAW_USER_META_DATA->>'ROLE'))
            ELSE COALESCE(NEW.RAW_USER_META_DATA->>'ROLE', 'Montaj Ekibi')
          END
        ELSE 'Montaj Ekibi'
      END,
      NEW.RAW_USER_META_DATA->>'AVATAR',
      'PENDING',
      FALSE
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ON_AUTH_USER_SYNC ON AUTH.USERS;
CREATE TRIGGER ON_AUTH_USER_SYNC
AFTER INSERT OR UPDATE OF EMAIL ON AUTH.USERS
FOR EACH ROW EXECUTE FUNCTION PUBLIC.EWATT_SYNC_AUTH_USER_TO_PROFILE();

-- ============================================================================

-- ============================================================================
-- 4) ASAMA ILERLETME: SMD/DIP KAPISI (stok_dizgi_public_update)
-- ============================================================================
-- V33 imzasi korunur: (text,text,text,integer,integer)
-- V33 is mantigi korunur (kismi DIP aktarimi / aktarim bazli ilerleme).
-- Eklenen: oturumlu kullanicilar icin SMD/DIP rol kapisi (admin/dizgi muaf).

drop function if exists public.stok_dizgi_public_update(text, text, text);
drop function if exists public.stok_dizgi_public_update(text, text, text, integer);

create or replace function public.stok_dizgi_public_update(
  p_token text,
  p_durum text,
  p_not text default null,
  p_adet integer default null,
  p_aktarim_no integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_mevcut_sira integer;
  v_hedef_sira integer;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_yapan text;
  v_onceki integer;
  v_kalan integer;
  v_secilen integer;
  v_dus integer;
  v_bekleyen integer;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki gecersiz.';
  end if;

  -- Yetki: dis link (anon) serbest. Oturumlu kullanici ise admin/smd/dip/dizgi olmali.
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_smd_step_user()
     and not public.ewatt_is_dip_step_user()
     and not public.ewatt_is_dizgi_step_user() then
    raise exception 'Bu islem icin yetkiniz yok.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki gecersiz.';
  end if;

  -- Rol-asama kapisi (oturumlu kullanicilar icin; admin/dizgi muaf)
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_dizgi_step_user() then
    if p_durum in ('smd_teslim_alindi', 'smd_diziliyor')
       and not public.ewatt_is_smd_step_user() then
      raise exception 'SMD asamalarini yalnizca SMD Atolyesi veya admin ilerletebilir.';
    end if;
    if p_durum in ('dip_devredildi', 'dip_diziliyor', 'ewatt_devredildi')
       and not public.ewatt_is_dip_step_user() then
      raise exception 'DIP asamalarini yalnizca DIP Dizgi veya admin ilerletebilir.';
    end if;
  end if;

  -- DIP tamamlandıktan / KK onayından sonra dış link salt okunur.
  if v_kayit.durum in ('ewatt_devredildi', 'stok_onaylandi') then
    raise exception 'Dizgi tamamlandı ve EWatt Şarj Montaj Ekibine devredildi. Bu link salt okunur.';
  end if;

  if p_durum not in (
    'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi',
    'dip_diziliyor', 'ewatt_devredildi'
  ) then
    raise exception 'Bu aşama dış linkten değiştirilemez: %', coalesce(p_durum, 'boş');
  end if;

  v_mevcut_sira := public.stok_dizgi_asama_sirasi(v_kayit.durum);
  v_hedef_sira := public.stok_dizgi_asama_sirasi(p_durum);

  -- SMD tamamlandıktan sonra SMD adımlarına geri dönülemez.
  if v_mevcut_sira >= public.stok_dizgi_asama_sirasi('smd_ara_stokta')
     and v_hedef_sira <= public.stok_dizgi_asama_sirasi('smd_diziliyor') then
    raise exception 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  -- ---------------- A) YENİ DIP AKTARIMI (ana `adet` DEĞİŞMEZ)
  if p_durum = 'dip_devredildi' then
    -- Aynı aşamada tekrar "başlat" çağrısı çift tık güvenliğidir; yeni aktarım
    -- açmaz. Liste boşsa (tetikleyici öncesi nadir durum) aşağıda aktarım eklenir.
    if v_kayit.durum = 'dip_devredildi'
       and coalesce(jsonb_array_length(v_kayit.dip_aktarimlari), 0) > 0 then
      return public.stok_dizgi_public_get(btrim(p_token));
    end if;

    if v_kayit.durum not in ('smd_ara_stokta', 'dip_devredildi', 'dip_diziliyor') then
      raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
        coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
    end if;

    -- Başlatılmayı bekleyen aktarım varken yeni aktarım açmak, aynı işin iki kez
    -- işlenmesine yol açabilir. Önce mevcut aktarımın başlatılması istenir.
    select count(*) into v_bekleyen
      from jsonb_array_elements(coalesce(v_kayit.dip_aktarimlari, '[]'::jsonb)) e
     where e->>'durum' = 'dip_devredildi';

    if v_bekleyen > 0 then
      raise exception 'Bu pakette başlatılmayı bekleyen bir DIP aktarımı var. Önce mevcut aktarımı DIP dizgiye alın.';
    end if;

    v_onceki := greatest(0, coalesce(v_kayit.dip_aktarilan_adet, 0));
    v_kalan := greatest(0, v_kayit.adet - v_onceki);

    if v_kalan <= 0 then
      raise exception 'Bu paketin tamamı DIP dizgiye aktarılmış.';
    end if;

    if p_adet is not null and p_adet > 0 then
      v_secilen := p_adet;
    elsif v_kayit.durum = 'smd_ara_stokta' then
      -- Eski v28 çağrıları adet vermezse kalanın tamamı aktarılır.
      v_secilen := v_kalan;
    else
      raise exception 'Yeni DIP aktarımı için adet belirtilmelidir. Kalan: % adet.', v_kalan;
    end if;

    if v_secilen > v_kalan then
      raise exception 'Seçilen adet kalan miktarı aşıyor. Kalan: % adet.', v_kalan;
    end if;

    -- Talebin ara stoktan karşılanan kısmı (C) paket oluşturulurken ara stoktan
    -- PEŞİN düşülmüştür. Bu yüzden toplam aktarılan adedin yalnızca C'yi aşan
    -- kısmı ara stoktan yeniden düşülür. Böylece hem çift düşme hem de C'nin
    -- kullanılmadan kaybolması engellenir. Kısmi aktarımlar toplandığında
    -- gerçek toplam düşüş daima (adet - C) olur.
    v_dus := greatest(0, v_onceki + v_secilen - coalesce(v_kayit.ara_stok_karsilanan_adet, 0))
           - greatest(0, v_onceki - coalesce(v_kayit.ara_stok_karsilanan_adet, 0));

    perform public.stok_dizgi_dip_aktarim_ekle(
      v_kayit.id,
      v_secilen,
      v_dus,
      'smd_ara_stok',
      v_yapan,
      coalesce(
        v_not,
        format(
          'DIP aktarımı: %s adet DIP dizgiye alındı; %s adet DIP ara stokta kaldı.',
          v_secilen,
          v_kalan - v_secilen
        )
      )
    );

    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  -- ---------------- B) AKTARIM BAZLI DIP İLERLETME
  if p_durum in ('dip_diziliyor', 'ewatt_devredildi') then
    if v_kayit.durum not in ('dip_devredildi', 'dip_diziliyor') then
      raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
        coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
    end if;

    perform public.stok_dizgi_dip_aktarim_guncelle(
      v_kayit.id, p_aktarim_no, p_durum, v_not, v_yapan
    );
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  -- ---------------- C) SMD ADIMLARI (paket düzeyi)
  if v_hedef_sira = v_mevcut_sira then
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  if not (
       (v_kayit.durum = 'gonderildi'        and p_durum = 'smd_teslim_alindi')
    or (v_kayit.durum = 'smd_teslim_alindi' and p_durum = 'smd_diziliyor')
  ) then
    raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
      coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
  end if;

  update public.stok_kart_dizgi
     set durum = p_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', p_durum,
             'not', v_not,
             'yapan', v_yapan
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

revoke all on function public.stok_dizgi_public_update(text, text, text, integer, integer) from public;
grant execute on function public.stok_dizgi_public_update(text, text, text, integer, integer)
  to anon, authenticated, service_role;

-- ============================================================================
-- 5) SMD TAMAMLA: SMD KAPISI (stok_dizgi_smd_tamamla)
-- ============================================================================
-- V27 imzasi korunur: (text,text,text)
-- Eklenen: oturumlu kullanicilar icin SMD/admin/dizgi kapisi (DIP tek basina tamamlayamaz).

create or replace function public.stok_dizgi_smd_tamamla(
  p_token text,
  p_secenek text,
  p_not text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_secenek text := lower(btrim(coalesce(p_secenek, '')));
  v_yapan text;
  v_durum text;
  v_aciklama text;
  v_smd_adet integer;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki gecersiz.';
  end if;

  -- Yetki: dis link (anon) serbest. Oturumlu kullanici SMD/admin/dizgi olmali (DIP tek basina SMD tamamlayamaz).
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_smd_step_user()
     and not public.ewatt_is_dizgi_step_user() then
    raise exception 'Bu islem icin yalnizca admin veya SMD Atolyesi yetkisi gereklidir.';
  end if;

  if v_secenek not in ('direkt', 'ara_stok') then
    raise exception 'Geçersiz SMD tamamlama seçeneği.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki geçersiz.';
  end if;

  if v_kayit.durum <> 'smd_diziliyor' then
    raise exception 'Bu iş paketi SMD tamamlama için uygun durumda değil.';
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  -- Talebin ara stoktan karşılanan kısmı daha önce düşüldü; SMD hattından
  -- yalnızca kalan adet çıkar. Böylece aynı miktar iki kez ara stoğa girmez.
  v_smd_adet := greatest(0, v_kayit.adet - coalesce(v_kayit.ara_stok_karsilanan_adet, 0));

  if v_secenek = 'direkt' then
    v_durum := 'dip_devredildi';
    v_aciklama := coalesce(v_not, 'SMD tamamlandı; tüm adet doğrudan DIP dizgiye devredildi.');
  else
    v_durum := 'smd_ara_stokta';
    v_aciklama := coalesce(
      v_not,
      format('SMD tamamlandı; %s adet DIP ara stoğa alındı.', v_smd_adet)
    );

    if v_smd_adet > 0 then
      insert into public.stok_dizgi_ara_stok (
        part_id, adet, son_takip_kodu, son_dizgi_id, aciklama, olusturan, created_at, updated_at
      ) values (
        v_kayit.part_id, v_smd_adet, v_kayit.takip_kodu, v_kayit.id,
        v_aciklama, v_yapan, now(), now()
      )
      on conflict (part_id) do update set
        adet = public.stok_dizgi_ara_stok.adet + excluded.adet,
        son_takip_kodu = excluded.son_takip_kodu,
        son_dizgi_id = excluded.son_dizgi_id,
        aciklama = excluded.aciklama,
        olusturan = excluded.olusturan,
        updated_at = now();

      insert into public.stok_dizgi_ara_stok_hareketler (
        part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
      ) values (
        v_kayit.part_id, v_smd_adet, 'smd_tamamlandi',
        v_kayit.takip_kodu, v_kayit.id, v_yapan
      );
    end if;
  end if;

  update public.stok_kart_dizgi
     set durum = v_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', v_durum,
             'not', v_aciklama,
             'yapan', v_yapan
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

revoke all on function public.stok_dizgi_smd_tamamla(text, text, text) from public;
grant execute on function public.stok_dizgi_smd_tamamla(text, text, text)
  to anon, authenticated, service_role;

-- ============================================================================
-- 6) DIP ARA STOKTAN CEKME: DIP KAPISI (stok_dizgi_ara_stok_cek)
-- ============================================================================
-- V33 imzasi korunur: (uuid,integer,text,text,uuid)
-- V33 is mantigi korunur (hedef pakete aktarim / yeni paket).
-- Eklenen: admin VEYA DIP step user VEYA eski dizgi step user (SMD tek basina cekemez).

drop function if exists public.stok_dizgi_ara_stok_cek(uuid, integer, text, text);

create or replace function public.stok_dizgi_ara_stok_cek(
  p_part_id uuid,
  p_adet integer,
  p_firma_sorumlu text default 'DIP Dizgi',
  p_not text default null,
  p_dizgi_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bakiye public.stok_dizgi_ara_stok%rowtype;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_yapan text := coalesce(nullif(btrim(coalesce(p_firma_sorumlu, '')), ''), 'DIP Dizgi');
  v_adet integer := coalesce(p_adet, 0);
  v_kalan integer;
  v_kalan_paket integer;
  v_bekleyen integer;
  v_dus integer;
  v_ad text;
  v_kod text;
  v_transfer jsonb;
begin
  -- Yetki: stok admin VEYA DIP step user VEYA eski DIZGI step user
  if not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_dip_step_user()
     and not public.ewatt_is_dizgi_step_user() then
    raise exception 'Bu islem icin yalnizca admin veya DIP Dizgi yetkisi gereklidir.';
  end if;

  if v_adet <= 0 then
    raise exception 'Çekilecek adet 0''dan büyük olmalıdır.';
  end if;

  -- ---------------- HEDEF PAKET: aynı takip numarasına yeni aktarım
  if p_dizgi_id is not null then
    select * into v_dizgi
      from public.stok_kart_dizgi
     where id = p_dizgi_id
     for update;

    if not found then
      raise exception 'Hedef dizgi paketi bulunamadı.';
    end if;

    if v_dizgi.part_id <> p_part_id then
      raise exception 'Seçilen paket ile kart / model eşleşmiyor.';
    end if;

    if v_dizgi.durum not in ('smd_ara_stokta', 'dip_devredildi', 'dip_diziliyor') then
      raise exception 'Seçilen paket yeni DIP aktarımı için uygun durumda değil (%).', v_dizgi.durum;
    end if;

    select count(*) into v_bekleyen
      from jsonb_array_elements(coalesce(v_dizgi.dip_aktarimlari, '[]'::jsonb)) e
     where e->>'durum' = 'dip_devredildi';

    if v_bekleyen > 0 then
      raise exception 'Bu pakette başlatılmayı bekleyen bir DIP aktarımı var. Önce mevcut aktarımı DIP dizgiye alın.';
    end if;

    v_kalan_paket := greatest(0, v_dizgi.adet - greatest(0, coalesce(v_dizgi.dip_aktarilan_adet, 0)));

    if v_kalan_paket <= 0 then
      raise exception 'Bu paketin tamamı DIP dizgiye aktarılmış.';
    end if;

    if v_adet > v_kalan_paket then
      raise exception 'Çekilecek adet paketin kalan miktarını aşıyor. Kalan: % adet.', v_kalan_paket;
    end if;

    -- Ara stoktan peşin düşülmüş kısım (C) korunur; bu aktarım için yalnızca
    -- C'yi aşan adet gerçekten bakiyeden düşülür.
    v_dus := greatest(0, greatest(0, coalesce(v_dizgi.dip_aktarilan_adet, 0)) + v_adet - coalesce(v_dizgi.ara_stok_karsilanan_adet, 0))
           - greatest(0, greatest(0, coalesce(v_dizgi.dip_aktarilan_adet, 0)) - coalesce(v_dizgi.ara_stok_karsilanan_adet, 0));

    v_transfer := public.stok_dizgi_dip_aktarim_ekle(
      v_dizgi.id, v_adet, v_dus, 'ara_stok_cek', v_yapan,
      coalesce(
        v_not,
        format('DIP ara stoktan %s adet aynı takip numarasına aktarıldı.', v_adet)
      )
    );

    select adet into v_kalan from public.stok_dizgi_ara_stok where part_id = p_part_id;
    select p.ad, p.kod into v_ad, v_kod
      from public.stok_parts p where p.id = p_part_id;
    select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi.id;

    return jsonb_build_object(
      'id', v_dizgi.id,
      'takip_kodu', v_dizgi.takip_kodu,
      'public_token', v_dizgi.public_token,
      'part_id', p_part_id,
      'part_ad', coalesce(v_ad, 'Parça'),
      'part_kod', v_kod,
      'adet', v_adet,
      'kalan_bakiye', coalesce(v_kalan, 0),
      'durum', v_dizgi.durum,
      'dizgi_id', v_dizgi.id,
      'aktarim_no', coalesce((v_transfer->>'no')::int, null),
      'kalan_adet', greatest(0, v_kalan_paket - v_adet)
    );
  end if;

  -- ---------------- ESKİ DAVRANIŞ: yeni DIP paketi aç
  select * into v_bakiye
    from public.stok_dizgi_ara_stok
   where part_id = p_part_id
   for update;

  if not found then
    raise exception 'Bu kart için DIP ara stok bakiyesi bulunamadı.';
  end if;

  if v_adet > v_bakiye.adet then
    raise exception 'İstenen adet ara stok bakiyesini aşıyor. Maksimum: %', v_bakiye.adet;
  end if;

  v_kalan := v_bakiye.adet - v_adet;

  update public.stok_dizgi_ara_stok
     set adet = v_kalan,
         aciklama = coalesce(v_not, aciklama),
         updated_at = now()
   where part_id = p_part_id;

  insert into public.stok_dizgi_ara_stok_hareketler (
    part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
  ) values (
    p_part_id, -v_adet, 'dipye_gonderildi', v_bakiye.son_takip_kodu,
    v_bakiye.son_dizgi_id, v_yapan
  );

  insert into public.stok_kart_dizgi (
    part_id, adet, firma_sorumlu, durum, kaynak_ara_stok,
    ara_stok_karsilanan_adet, aciklama, dip_aktarilan_adet, dip_aktarimlari,
    durum_gecmisi
  ) values (
    p_part_id, v_adet, v_yapan, 'dip_devredildi', true, v_adet, v_not,
    v_adet,
    jsonb_build_array(
      jsonb_build_object(
        'no', 1,
        'adet', v_adet,
        'kaynak', 'ara_stok_cek',
        'durum', 'dip_devredildi',
        'zaman', now(),
        'yapan', v_yapan,
        'not', v_not,
        'kk_kabul_adet', null,
        'kk_red_adet', null,
        'kk_notu', null,
        'kk_zaman', null,
        'kk_yapan', null
      )
    ),
    jsonb_build_array(
      jsonb_build_object(
        'zaman', now(),
        'asama', 'dip_devredildi',
        'not', coalesce(v_not, format('DIP ara stoktan %s adet çekilerek DIP dizgi başlatıldı.', v_adet)),
        'yapan', v_yapan
      )
    )
  )
  returning * into v_dizgi;

  select p.ad, p.kod into v_ad, v_kod
    from public.stok_parts p where p.id = p_part_id;

  return jsonb_build_object(
    'id', v_dizgi.id,
    'takip_kodu', v_dizgi.takip_kodu,
    'public_token', v_dizgi.public_token,
    'part_id', p_part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'part_kod', v_kod,
    'adet', v_adet,
    'kalan_bakiye', v_kalan,
    'durum', 'dip_devredildi',
    'dizgi_id', v_dizgi.id,
    'aktarim_no', 1,
    'kalan_adet', 0
  );
end;
$$;

revoke all on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text, uuid) from public;
grant execute on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text, uuid)
  to authenticated, service_role;

-- 7) RLS UPDATE POLITIKALARI: STOK_KART_DIZGI
-- ============================================================================
-- SMD/DIP/DIZGI step user'lar UPDATE yapabilsin; INSERT/DELETE admin'de kalsın.

DO $$
BEGIN
  IF TO_REGCLASS('PUBLIC.STOK_KART_DIZGI') IS NULL THEN
    RETURN;
  END IF;

  DROP POLICY IF EXISTS EWATT_V21_UPDATE_STOK_KART_DIZGI ON PUBLIC.STOK_KART_DIZGI;
  DROP POLICY IF EXISTS EWATT_V34_UPDATE_STOK_KART_DIZGI ON PUBLIC.STOK_KART_DIZGI;

  CREATE POLICY EWATT_V34_UPDATE_STOK_KART_DIZGI
    ON PUBLIC.STOK_KART_DIZGI FOR UPDATE TO AUTHENTICATED
    USING (
      PUBLIC.EWATT_IS_STOK_ADMIN_USER()
      OR PUBLIC.EWATT_IS_SMD_STEP_USER()
      OR PUBLIC.EWATT_IS_DIP_STEP_USER()
      OR PUBLIC.EWATT_IS_DIZGI_STEP_USER()
    )
    WITH CHECK (
      PUBLIC.EWATT_IS_STOK_ADMIN_USER()
      OR PUBLIC.EWATT_IS_SMD_STEP_USER()
      OR PUBLIC.EWATT_IS_DIP_STEP_USER()
      OR PUBLIC.EWATT_IS_DIZGI_STEP_USER()
    );
END;
$$;

-- ============================================================================
-- 8) BILDIRIMLER TABLOSU: TARGET KISITLAMASI GUNCELLEME
-- ============================================================================
-- v29'da 'smd', 'dip', 'kk' eklendi; 'dizgi' eski hesaplar için de kalmalı

DO $$
BEGIN
  IF TO_REGCLASS('PUBLIC.BILDIRIMLER') IS NOT NULL THEN
    ALTER TABLE PUBLIC.BILDIRIMLER
      DROP CONSTRAINT IF EXISTS BILDIRIMLER_TARGET_CHECK;
    ALTER TABLE PUBLIC.BILDIRIMLER
      ADD CONSTRAINT BILDIRIMLER_TARGET_CHECK
      CHECK (TARGET IS NULL OR TARGET IN ('SMD', 'DIP', 'KK', 'DIZGI', 'MONTAJ', 'YONETICI'));
  END IF;
END $$;

NOTIFY PGRST, 'RELOAD SCHEMA';

-- ============================================================================
-- DOGRULAMA KOMUTLARI (Supabase SQL Editor'da calistirin)
-- ============================================================================
-- 1) Profiles constraint testi:
--    INSERT INTO public.profiles (id, email, full_name, role, approval_status) 
--    VALUES (gen_random_uuid(), 'test@test.com', 'Test', 'gecersiz', 'pending');
--    -> HATA vermeli (CHECK constraint)

-- 2) Yeni roller için step user fonksiyonlari:
--    SELECT public.ewatt_is_smd_step_user();  -- smd rolunde onayli user icin true
--    SELECT public.ewatt_is_dip_step_user();  -- dip rolunde onayli user icin true
--    SELECT public.ewatt_is_dizgi_step_user(); -- dizgi/smd/dip rolunde onayli user icin true

-- 3) Trigger testi (kayit ekranindan smd/dip role ile kayit olundugunda):
--    profiles.role = 'smd' veya 'dip' olarak yazilmalı, 'Montaj Ekibi' fallback'e dusmemeli.

notify pgrst, 'reload schema';
