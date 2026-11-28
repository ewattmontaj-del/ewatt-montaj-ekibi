-- supabase/fix_dizgi_role_step_access_v21.sql
-- Dizgi Atölyesi'ne yürütme adımlarını açar; QC / ana stok ve ara stok çekme
-- yalnızca STOK admin'de kalır. v17 + v18/v19 + v20 migrasyonlarından sonra
-- Supabase SQL Editor'da bir kez çalıştırın.
--
-- Açılan adımlar: Kartlar Teslim Alındı, SMD Dizgi Başladı, SMD Dizgi Tamamlandı,
-- DIP Dizgi Başladı, DIP Dizgi Tamamlandı (EWatt devri).
-- Kapalı kalanlar: yeni paket oluşturma, ara stoktan çekip DIP başlatma,
-- Kalite Kontrol & Onay (Ana Stoğa Al), paket düzenleme / silme.

-- ---------------------------------------------------------------- 0) YETKİ YARDIMCISI
-- yalnızca profiles.role = 'dizgi' VE approval_status = 'approved' kullanıcıları.
create or replace function public.ewatt_is_dizgi_step_user()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' then
    return true;
  end if;
  if auth.uid() is null or to_regclass('public.profiles') is null then
    return false;
  end if;
  return exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and p.approval_status = 'approved'
       and lower(trim(coalesce(p.role, ''))) = 'dizgi'
  );
end;
$$;

revoke all on function public.ewatt_is_dizgi_step_user() from public, anon;
grant execute on function public.ewatt_is_dizgi_step_user() to authenticated, service_role;

-- ---------------------------------------------------------------- 1) AŞAMA İLERLETME (ADMIN + DİZGİ)
-- ?dizgi=TOKEN bağlantısı ile oturumsuz erişim korunur; oturumlu kullanıcı yalnızca
-- stok admini veya onaylı dizgi hesabı ise yazabilir.
create or replace function public.stok_dizgi_public_update(
  p_token text,
  p_durum text,
  p_not text default null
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
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_dizgi_step_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki geçersiz.';
  end if;

  if public.stok_dizgi_asama_sirasi(v_kayit.durum) >= 5 then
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

  if v_hedef_sira = v_mevcut_sira then
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  if v_mevcut_sira >= 3 and v_hedef_sira <= 2 then
    raise exception 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  end if;

  if v_hedef_sira <> v_mevcut_sira + 1 then
    raise exception 'Aşamalar sırayla ilerletilmelidir. Beklenen adım: %',
      case v_mevcut_sira + 1
        when 1 then 'Kartlar Teslim Alındı'
        when 2 then 'SMD Diziliyor'
        when 3 then 'SMD Bitti — DIP Dizgiye Devret'
        when 4 then 'DIP Diziliyor'
        when 5 then 'DIP Bitti — EWatt Şarj Montaj Ekibine Devret'
        else 'bilinmiyor'
      end;
  end if;

  update public.stok_kart_dizgi
     set durum = p_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', p_durum,
             'not', v_not,
             'yapan', coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci')
           )
         ),
         completed_at = case when p_durum = 'ewatt_devredildi' then now() else v_kayit.completed_at end,
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

revoke all on function public.stok_dizgi_public_update(text, text, text) from public;
grant execute on function public.stok_dizgi_public_update(text, text, text)
  to anon, authenticated, service_role;

-- SMD tamamlama (direkt DIP veya DIP ara stoğa alma): yürütme adımıdır.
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
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  -- Dış link (anon), stok admini veya onaylı dizgi atölyesi ilerletebilir.
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_dizgi_step_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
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

  if v_secenek = 'direkt' then
    v_durum := 'dip_devredildi';
    v_aciklama := coalesce(v_not, 'SMD tamamlandı; tüm adet doğrudan DIP dizgiye devredildi.');
  else
    v_durum := 'smd_ara_stokta';
    v_aciklama := coalesce(v_not, 'SMD tamamlandı; adet DIP ara stoğa alındı.');

    insert into public.stok_dizgi_ara_stok (
      part_id, adet, son_takip_kodu, son_dizgi_id, aciklama, olusturan, created_at, updated_at
    ) values (
      v_kayit.part_id, v_kayit.adet, v_kayit.takip_kodu, v_kayit.id,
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
      v_kayit.part_id, v_kayit.adet, 'smd_tamamlandi', v_kayit.takip_kodu, v_kayit.id, v_yapan
    );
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

-- ---------------------------------------------------------------- 2) UPDATE RLS POLİTİKASI
-- INSERT / DELETE politikaları admin'de kalır; yalnızca UPDATE dizgi'ye açılır.
do $$
begin
  if to_regclass('public.stok_kart_dizgi') is null then
    return;
  end if;

  drop policy if exists ewatt_v18_update_stok_kart_dizgi on public.stok_kart_dizgi;
  drop policy if exists ewatt_v19_update_stok_kart_dizgi on public.stok_kart_dizgi;
  drop policy if exists ewatt_v21_update_stok_kart_dizgi on public.stok_kart_dizgi;

  create policy ewatt_v21_update_stok_kart_dizgi
    on public.stok_kart_dizgi for update to authenticated
    using (
      public.ewatt_is_stok_admin_user()
      or public.ewatt_is_dizgi_step_user()
    )
    with check (
      public.ewatt_is_stok_admin_user()
      or public.ewatt_is_dizgi_step_user()
    );
end;
$$;

-- ---------------------------------------------------------------- 3) ADMIN'DE KALANLAR (KİLİT)
-- QC / ana stok onayı: yalnızca ewatt_is_stok_admin_user().
create or replace function public.stok_dizgi_qc_onayla(
  p_id uuid,
  p_saglam integer,
  p_hatali integer default 0,
  p_not text default null,
  p_yapan text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_yapan text := nullif(btrim(coalesce(p_yapan, '')), '');
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where id = p_id
   for update;

  if not found then
    raise exception 'Dizgi iş paketi bulunamadı.';
  end if;

  if v_kayit.durum <> 'ewatt_devredildi' then
    raise exception 'Bu iş kalite kontrol onayı için hazır değil.';
  end if;

  if p_saglam is null or p_saglam <= 0 then
    raise exception 'Sağlam adet 0''dan büyük olmalıdır.';
  end if;

  if p_hatali is null or p_hatali < 0 then
    raise exception 'Hatalı adet negatif olamaz.';
  end if;

  if p_saglam + p_hatali > v_kayit.adet then
    raise exception 'Sağlam + hatalı adet, iş paketi adedini aşamaz.';
  end if;

  perform public.stok_hareket_ekle(v_kayit.part_id, p_saglam, 'giris', v_yapan);

  update public.stok_kart_dizgi
     set durum = 'stok_onaylandi',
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
   where id = v_kayit.id;

  return jsonb_build_object(
    'id', v_kayit.id,
    'durum', 'stok_onaylandi',
    'saglam_adet', p_saglam,
    'hatali_adet', p_hatali
  );
end;
$$;

revoke all on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  to authenticated, service_role;

-- Ara stoktan çekip DIP başlatma: yalnızca ewatt_is_stok_admin_user().
create or replace function public.stok_dizgi_ara_stok_cek(
  p_part_id uuid,
  p_adet integer,
  p_firma_sorumlu text default 'DIP Dizgi',
  p_not text default null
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
  v_ad text;
  v_kod text;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if v_adet <= 0 then
    raise exception 'Çekilecek adet 0''dan büyük olmalıdır.';
  end if;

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
    part_id, adet, firma_sorumlu, durum, kaynak_ara_stok, aciklama, durum_gecmisi
  ) values (
    p_part_id, v_adet, v_yapan, 'dip_devredildi', true, v_not,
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
    'durum', 'dip_devredildi'
  );
end;
$$;

revoke all on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text) from public;
grant execute on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
