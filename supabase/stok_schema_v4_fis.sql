-- supabase/stok_schema_v4_fis.sql
-- Stok & Üretim modülü v4: fatura yerine otomatik fiş numarası.
-- Mevcut supabase/stok_schema.sql ve supabase/stok_schema_v2_v3.sql dosyaları
-- değiştirilmez; bu dosya yalnızca gerekli fonksiyonları yeniden tanımlar.
-- Supabase SQL Editor'da bir kez çalıştırın. (Bu dosya agent tarafından çalıştırılmaz.)
--
-- Not: stok_islemler.fatura_no kolonu yeniden kullanılır; yalnızca etiketi
-- "Fiş No" olarak değişir. Kolon adı geriye dönük uyumluluk için korunur.

-- ============================================================================
-- 1) FİŞ NUMARASI
-- ----------------------------------------------------------------------------
-- Fiş numarası kullanıcıdan alınmaz; her müşteri çıkışında sistem üretir.
-- Biçim: FIS-<6 haneli global sıra>  (ör. FIS-000058)
-- ============================================================================

-- v2/v3 çalıştırılmadıysa gerekli kolonları güvenceye al (kolon adları korunur).
alter table stok_islemler add column if not exists fatura_no text;
alter table stok_islemler add column if not exists fatura_tarihi date;
alter table stok_cihazlar add column if not exists fatura_no text;

create sequence if not exists stok_fis_seq start 1;

create or replace function stok_next_fis_no() returns text
language plpgsql as $$
declare
  v_max integer := 0;
  v_sira integer;
begin
  select greatest(
    coalesce((select max(substring(fatura_no from '^FIS-([0-9]{6})$')::integer) from stok_islemler where fatura_no ~ '^FIS-[0-9]{6}$'), 0),
    coalesce((select max(substring(fatura_no from '^FIS-[0-9]{4}-([0-9]{6})$')::integer) from stok_islemler where fatura_no ~ '^FIS-[0-9]{4}-[0-9]{6}$'), 0),
    coalesce((select max(substring(fatura_no from '^FIS-([0-9]{6})$')::integer) from stok_cihazlar where fatura_no ~ '^FIS-[0-9]{6}$'), 0),
    coalesce((select max(substring(fatura_no from '^FIS-[0-9]{4}-([0-9]{6})$')::integer) from stok_cihazlar where fatura_no ~ '^FIS-[0-9]{4}-[0-9]{6}$'), 0)
  ) into v_max;

  if v_max > 0 then
    perform setval('stok_fis_seq', greatest(v_max, (select last_value from stok_fis_seq)), true);
  end if;

  v_sira := nextval('stok_fis_seq');
  return 'FIS-' || lpad(v_sira::text, 6, '0');
end;
$$;

-- ============================================================================
-- 2) ÜRETİM / ÇIKIŞ
-- ----------------------------------------------------------------------------
-- Müşteriye çıkışta fiş numarası her zaman stok_next_fis_no() ile üretilir.
-- Kullanıcıdan gelen p_fatura_no değeri yok sayılır. Hazır stok üretiminde
-- fiş numarası tutulmaz.
-- ============================================================================
create or replace function stok_uretim_kaydet_v2(
  p_model_id uuid,
  p_hedef text,
  p_musteri_adi text default null,
  p_not_metni text default null,
  p_renk text default null,
  p_kalemler jsonb default '[]'::jsonb,
  p_olusturan text default null,
  p_fatura_no text default null,
  p_fatura_tarihi date default null,
  p_seri_takip boolean default true
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_model stok_models%rowtype;
  v_seri text;
  v_cihaz_id uuid;
  v_kalem record;
  v_neden text;
  v_adet integer := 0;
  v_fatura_no text := null;
  v_fatura_tarihi date := p_fatura_tarihi;
  v_seri_takip boolean := coalesce(p_seri_takip, true);
begin
  if p_hedef not in ('musteriye', 'hazir_stok') then
    raise exception 'Geçersiz hedef: %', p_hedef;
  end if;

  if p_kalemler is not null and jsonb_typeof(p_kalemler) <> 'array' then
    raise exception 'Parça listesi geçersiz.';
  end if;

  select * into v_model
    from stok_models
   where id = p_model_id and aktif = true;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  if p_hedef = 'musteriye' then
    if coalesce(trim(p_musteri_adi), '') = '' then
      raise exception 'Müşteriye çıkışta müşteri adı zorunludur.';
    end if;

    if v_seri_takip then
      raise exception 'Seri takipli müşteri çıkışında cihaz seçimi zorunludur.';
    end if;

    -- Fiş numarası kullanıcıdan alınmaz; her kayıtta sistem üretir.
    v_fatura_no := stok_next_fis_no();

    if v_fatura_no is null then
      raise exception 'Müşteriye çıkışta fiş oluşturulmalıdır.';
    end if;

    v_fatura_tarihi := coalesce(v_fatura_tarihi, current_date);
  else
    -- Fiş yalnızca müşteriye çıkışta tutulur.
    v_fatura_no := null;
    v_fatura_tarihi := null;
  end if;

  v_neden := case when p_hedef = 'hazir_stok' then 'uretim' else 'satis' end;

  insert into stok_islemler (
    model_id,
    hedef,
    musteri_adi,
    not_metni,
    fatura_no,
    fatura_tarihi,
    seri_nolar,
    seri_takip,
    olusturan
  )
  values (
    p_model_id,
    p_hedef,
    nullif(trim(p_musteri_adi), ''),
    nullif(trim(p_not_metni), ''),
    v_fatura_no,
    v_fatura_tarihi,
    null,
    v_seri_takip,
    nullif(trim(p_olusturan), '')
  )
  returning id into v_islem_id;

  -- Müşteriye seri takipsiz çıkış: hazır stoktan bir adet düşülür.
  -- Parça düşümü yapılmaz; parçalar hazır stok üretiminde tüketilmiştir.
  if p_hedef = 'musteriye' then
    if v_model.hazir_stok <= 0 then
      raise exception 'Hazır stokta satılabilir cihaz yok.';
    end if;

    update stok_models
       set hazir_stok = hazir_stok - 1
     where id = p_model_id;

    insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id, olusturan)
    values (null, p_model_id, -1, 'satis', v_islem_id, nullif(trim(p_olusturan), ''));

    return jsonb_build_object(
      'islem_id', v_islem_id,
      'seri_no', null,
      'cihaz_id', null,
      'kalem_sayisi', 0,
      'fatura_no', v_fatura_no
    );
  end if;

  -- Hazır stok üretimi: seçilen reçete parçalarını düş.
  for v_kalem in
    select (elem->>'part_id')::uuid as part_id,
           coalesce((elem->>'miktar')::integer, 0) as miktar
      from jsonb_array_elements(coalesce(p_kalemler, '[]'::jsonb)) as elem
  loop
    if v_kalem.part_id is null then
      raise exception 'Parça seçimi geçersiz.';
    end if;

    if v_kalem.miktar <= 0 then
      raise exception 'Parça miktarı 0''dan büyük olmalıdır.';
    end if;

    insert into stok_islem_kalemleri (islem_id, part_id, miktar, renk)
    values (v_islem_id, v_kalem.part_id, v_kalem.miktar, nullif(trim(p_renk), ''));

    insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id, olusturan)
    values (
      v_kalem.part_id,
      p_model_id,
      -v_kalem.miktar,
      v_neden,
      v_islem_id,
      nullif(trim(p_olusturan), '')
    );

    update stok_parts
       set stok = stok - v_kalem.miktar
     where id = v_kalem.part_id;

    v_adet := v_adet + 1;
  end loop;

  if v_seri_takip then
    v_seri := stok_next_serial(v_model.kisa_ad);

    insert into stok_cihazlar (seri_no, model_id, renk, durum, olusturan)
    values (
      v_seri,
      p_model_id,
      nullif(trim(p_renk), ''),
      'hazir_stok',
      nullif(trim(p_olusturan), '')
    )
    returning id into v_cihaz_id;

    update stok_islemler
       set seri_nolar = array[v_seri]
     where id = v_islem_id;
  end if;

  update stok_models
     set hazir_stok = hazir_stok + 1
   where id = p_model_id;

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'seri_no', v_seri,
    'cihaz_id', v_cihaz_id,
    'kalem_sayisi', v_adet,
    'fatura_no', v_fatura_no
  );
end;
$$;

-- ============================================================================
-- 3) MÜŞTERİYE CİHAZ ÇIKIŞI (seri takipli)
-- ----------------------------------------------------------------------------
-- Fiş numarası her zaman sistem tarafından üretilir; p_fatura_no yok sayılır.
-- ============================================================================
create or replace function stok_musteri_cihaz_cikis(
  p_model_id uuid,
  p_seri_no text,
  p_musteri_adi text,
  p_fatura_no text,
  p_fatura_tarihi date default null,
  p_not_metni text default null,
  p_olusturan text default null
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_model stok_models%rowtype;
  v_cihaz stok_cihazlar%rowtype;
  v_seri text := nullif(trim(coalesce(p_seri_no, '')), '');
  v_fatura_no text := null;
  v_fatura_tarihi date := coalesce(p_fatura_tarihi, current_date);
begin
  if coalesce(trim(p_musteri_adi), '') = '' then
    raise exception 'Müşteriye çıkışta müşteri adı zorunludur.';
  end if;

  if v_seri is null then
    raise exception 'Müşteriye çıkışta seri no zorunludur.';
  end if;

  -- Fiş numarası kullanıcıdan alınmaz; her kayıtta sistem üretir.
  v_fatura_no := stok_next_fis_no();

  if v_fatura_no is null then
    raise exception 'Müşteriye çıkışta fiş oluşturulmalıdır.';
  end if;

  select * into v_model
    from stok_models
   where id = p_model_id and aktif = true;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  select * into v_cihaz
    from stok_cihazlar
   where seri_no = v_seri
   for update;

  if not found then
    raise exception 'Seçilen seri no bulunamadı.';
  end if;

  if v_cihaz.model_id <> p_model_id then
    raise exception 'Seçilen seri bu modele ait değil.';
  end if;

  if v_cihaz.durum <> 'hazir_stok' then
    raise exception 'Seçilen seri hazır stok durumunda değil.';
  end if;

  if v_model.hazir_stok <= 0 then
    raise exception 'Hazır stokta satılabilir cihaz yok.';
  end if;

  insert into stok_islemler (
    model_id,
    hedef,
    musteri_adi,
    not_metni,
    fatura_no,
    fatura_tarihi,
    seri_nolar,
    seri_takip,
    olusturan
  )
  values (
    p_model_id,
    'musteriye',
    nullif(trim(p_musteri_adi), ''),
    nullif(trim(p_not_metni), ''),
    v_fatura_no,
    v_fatura_tarihi,
    array[v_seri],
    true,
    nullif(trim(p_olusturan), '')
  )
  returning id into v_islem_id;

  update stok_cihazlar
     set durum = 'musteride',
         musteri_adi = nullif(trim(p_musteri_adi), ''),
         fatura_no = v_fatura_no
   where id = v_cihaz.id;

  update stok_models
     set hazir_stok = hazir_stok - 1
   where id = p_model_id;

  insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id, olusturan)
  values (null, p_model_id, -1, 'satis', v_islem_id, nullif(trim(p_olusturan), ''));

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'seri_no', v_seri,
    'cihaz_id', v_cihaz.id,
    'kalem_sayisi', 0,
    'fatura_no', v_fatura_no
  );
end;
$$;

-- ============================================================================
-- 4) ESKİ İMZA KORUNUR
-- ----------------------------------------------------------------------------
-- Daha önce stok_uretim_kaydet çağıran kodlar için imza aynı bırakılır.
-- Müşteriye çıkış artık fişsiz yapılamaz; hazır stok üretimi v2'ye devredilir.
-- ============================================================================
create or replace function stok_uretim_kaydet(
  p_model_id uuid,
  p_hedef text,
  p_musteri_adi text default null,
  p_not_metni text default null,
  p_renk text default null,
  p_kalemler jsonb default '[]'::jsonb,
  p_olusturan text default null
) returns jsonb
language plpgsql
as $$
begin
  if p_hedef = 'musteriye' then
    raise exception 'Müşteriye çıkışta fiş oluşturulmalıdır.';
  end if;

  return stok_uretim_kaydet_v2(
    p_model_id,
    p_hedef,
    p_musteri_adi,
    p_not_metni,
    p_renk,
    p_kalemler,
    p_olusturan,
    null,
    null,
    true
  );
end;
$$;

notify pgrst, 'reload schema';
