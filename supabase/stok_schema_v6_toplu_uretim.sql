-- supabase/stok_schema_v6_toplu_uretim.sql
-- Stok & Üretim modülü v6: tek transaction'da çoklu cihaz üretimi.
--
-- Amaç:
--   * "Kaç cihaz hazırladınız?" sayısı kadar hazır cihaz üretmek.
--   * Parça düşümünü toplam miktar üzerinden tek seferde yapmak.
--   * Her cihaz için stok_next_serial() ile seri üretip stok_cihazlar'a
--     'hazir_stok' olarak yazmak.
--   * Herhangi bir hata olursa tüm değişiklikleri geri almak (tek transaction).
--
-- Yeni tablo/kolon eklenmez. Mevcut supabase/stok_schema.sql,
-- stok_schema_v2_v3.sql, stok_schema_v4_fis.sql ve
-- stok_schema_v5_hazir_cikis.sql dosyaları değiştirilmez.
-- Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.

-- v4 uygulanmadıysa gerekli kolonları güvenceye al (kolon adları korunur).
alter table stok_islemler add column if not exists seri_nolar text[];
alter table stok_islemler add column if not exists seri_takip boolean not null default true;

-- ============================================================================
-- TOPLU HAZIR STOK ÜRETİMİ
-- ----------------------------------------------------------------------------
-- p_adet             : üretilecek cihaz sayısı (en az 1)
-- p_kalemler         : toplam düşülecek parçalar [{ "part_id": uuid, "miktar": n }]
--                      (uygulama katmanı reçete miktarı × cihaz sayısı gönderir)
-- p_seri_takip true  : p_adet kadar seri üretilir, stok_cihazlar'a yazılır
-- p_seri_takip false : seri üretilmez, yalnızca stok_models.hazir_stok artar
--
-- stok_parts.stok yalnızca bu fonksiyon içinde, stok_hareketler kaydıyla
-- birlikte değişir. Hata durumunda tümü geri alınır.
-- ============================================================================
create or replace function stok_toplu_uretim_kaydet(
  p_model_id uuid,
  p_adet integer,
  p_renk text default null,
  p_not_metni text default null,
  p_kalemler jsonb default '[]'::jsonb,
  p_olusturan text default null,
  p_seri_takip boolean default true
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_model stok_models%rowtype;
  v_kalem record;
  v_adet integer := coalesce(p_adet, 1);
  v_seri text;
  v_cihaz_id uuid;
  v_seri_list text[] := '{}';
  v_cihaz_idler uuid[] := '{}';
  v_i integer;
  v_kalem_sayisi integer := 0;
  v_seri_takip boolean := coalesce(p_seri_takip, true);
begin
  if v_adet is null or v_adet < 1 then
    raise exception 'Cihaz sayısı en az 1 olmalıdır.';
  end if;

  if p_kalemler is not null and jsonb_typeof(p_kalemler) <> 'array' then
    raise exception 'Parça listesi geçersiz.';
  end if;

  select * into v_model
    from stok_models
   where id = p_model_id and aktif = true
   for update;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  insert into stok_islemler (
    model_id,
    hedef,
    musteri_adi,
    not_metni,
    seri_nolar,
    seri_takip,
    olusturan
  )
  values (
    p_model_id,
    'hazir_stok',
    null,
    nullif(trim(p_not_metni), ''),
    null,
    v_seri_takip,
    nullif(trim(p_olusturan), '')
  )
  returning id into v_islem_id;

  -- Parça düşümü: uygulama toplam miktarı (reçete × cihaz sayısı) gönderir.
  -- Tek seferde düşülür; stok_parts'a başka yoldan yazılmaz.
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
      'uretim',
      v_islem_id,
      nullif(trim(p_olusturan), '')
    );

    update stok_parts
       set stok = stok - v_kalem.miktar
     where id = v_kalem.part_id;

    v_kalem_sayisi := v_kalem_sayisi + 1;
  end loop;

  -- Cihaz kayıtları: seri takipli üretimde her cihaz için ayrı seri no.
  if v_seri_takip then
    for v_i in 1..v_adet loop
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

      v_seri_list := array_append(v_seri_list, v_seri);
      v_cihaz_idler := array_append(v_cihaz_idler, v_cihaz_id);
    end loop;
  end if;

  update stok_models
     set hazir_stok = hazir_stok + v_adet
   where id = p_model_id;

  update stok_islemler
     set seri_nolar = case when cardinality(v_seri_list) > 0 then v_seri_list else null end
   where id = v_islem_id;

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'adet', v_adet,
    'seri_no', case when cardinality(v_seri_list) > 0 then v_seri_list[1] else null end,
    'seri_nolar', to_jsonb(v_seri_list),
    'cihaz_id', case when cardinality(v_cihaz_idler) > 0 then v_cihaz_idler[1] else null end,
    'cihaz_idler', to_jsonb(v_cihaz_idler),
    'kalem_sayisi', v_kalem_sayisi,
    'fatura_no', null
  );
end;
$$;

notify pgrst, 'reload schema';
