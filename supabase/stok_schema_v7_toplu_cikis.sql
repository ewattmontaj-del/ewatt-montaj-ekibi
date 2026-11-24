-- supabase/stok_schema_v7_toplu_cikis.sql
-- Stok & Üretim modülü v7: hazır cihaz stoğundan çoklu (adetli) müşteri çıkışı.
--
-- Amaç:
--   * Seri takipli modda adet kadar seri tek fiş altında 'musteride' yapılır.
--   * Seri takipsiz modda yalnızca stok_models.hazir_stok adet kadar azalır.
--   * Tüm işlem tek transaction içinde çalışır; hata olursa hiçbir cihaz
--     durumu ve sayaç değişmez.
--   * stok_parts'a (parça stoğuna) dokunulmaz.
--
-- Yeni tablo/kolon eklenmez. Mevcut supabase/stok_schema.sql,
-- stok_schema_v2_v3.sql, stok_schema_v4_fis.sql, stok_schema_v5_hazir_cikis.sql
-- ve stok_schema_v6_toplu_uretim.sql dosyaları değiştirilmez.
-- v5 fonksiyonu (stok_hazir_cihaz_cikis) silinmez; yanında yeni fonksiyon tanımlanır.
-- Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.

-- ============================================================================
-- 1) GEREKLİ ALANLAR VE FİŞ NUMARASI (önceki sürümler uygulanmadıysa da çalışsın)
-- ============================================================================
alter table stok_islemler add column if not exists fatura_no text;
alter table stok_islemler add column if not exists fatura_tarihi date;
alter table stok_islemler add column if not exists seri_nolar text[];
alter table stok_islemler add column if not exists seri_takip boolean not null default true;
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
-- 2) HAZIR CİHAZ TOPLU ÇIKIŞI
-- ----------------------------------------------------------------------------
-- p_seri_nolar dolu:
--   * p_adet = dizi uzunluğu olmalıdır.
--   * Satırlar for update ile kilitlenir.
--   * Tüm seriler aynı modele ait olmalı; model seri kaydından alınır.
--   * durum 'hazir_stok' olmayan seri varsa hata verilir.
--   * Tüm seriler 'musteride' yapılır, her seri için satis hareketi yazılır.
--   * Modelin hazir_stok değeri seri sayısı kadar azaltılır.
-- p_seri_nolar boş/null:
--   * p_model_id zorunludur, p_adet >= 1 olmalıdır.
--   * Yalnızca modelin hazir_stok değeri p_adet kadar azaltılır.
--   * stok_cihazlar'a dokunulmaz; tek satis hareketi (miktar = -p_adet) yazılır.
-- Her iki durumda tek stok_islemler kaydı ve tek fiş numarası üretilir.
-- ============================================================================
create or replace function stok_hazir_cihaz_toplu_cikis(
  p_model_id uuid,
  p_seri_nolar text[],
  p_adet integer,
  p_musteri_adi text,
  p_not text
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_model stok_models%rowtype;
  v_model_id uuid := p_model_id;
  v_adet integer := coalesce(p_adet, 0);
  v_seri_list text[];
  v_seri_takip boolean := false;
  v_fatura_no text;
  v_fatura_tarihi date := current_date;
  v_bulunan integer := 0;
  v_uygun integer := 0;
  v_model_sayisi integer := 0;
  v_cihaz_id uuid := null;
begin
  if coalesce(trim(p_musteri_adi), '') = '' then
    raise exception 'Müşteriye çıkışta müşteri adı zorunludur.';
  end if;

  -- Boş / null seri dizisini normalize et.
  v_seri_list := array(
    select nullif(trim(elem), '')
      from unnest(coalesce(p_seri_nolar, '{}'::text[])) as elem
     where nullif(trim(elem), '') is not null
  );
  v_seri_takip := cardinality(v_seri_list) > 0;

  if v_seri_takip then
    if v_adet < 1 then
      raise exception 'Cihaz adedi en az 1 olmalıdır.';
    end if;

    if v_adet <> cardinality(v_seri_list) then
      raise exception 'Seçilen seri sayısı adet ile eşleşmiyor.';
    end if;

    if (select count(*) from unnest(v_seri_list) as x)
       <> (select count(distinct x) from unnest(v_seri_list) as x) then
      raise exception 'Aynı seri birden fazla kez seçilemez.';
    end if;

    -- Satırları kilitle (aggregate ile for update kullanılamaz).
    perform 1
      from stok_cihazlar
     where seri_no = any(v_seri_list)
     for update;

    select count(*)
      into v_bulunan
      from stok_cihazlar
     where seri_no = any(v_seri_list);

    if v_bulunan <> cardinality(v_seri_list) then
      raise exception 'Seçilen serilerden bazıları bulunamadı.';
    end if;

    select count(*)
      into v_uygun
      from stok_cihazlar
     where seri_no = any(v_seri_list)
       and durum = 'hazir_stok';

    if v_uygun <> cardinality(v_seri_list) then
      raise exception 'Seçilen serilerden bazıları hazır stok durumunda değil.';
    end if;

    select count(distinct model_id)
      into v_model_sayisi
      from stok_cihazlar
     where seri_no = any(v_seri_list);

    if v_model_sayisi <> 1 then
      raise exception 'Tüm seriler aynı modele ait olmalı.';
    end if;

    select model_id
      into v_model_id
      from stok_cihazlar
     where seri_no = any(v_seri_list)
     limit 1;

    if p_model_id is not null and p_model_id <> v_model_id then
      raise exception 'Tüm seriler aynı modele ait olmalı.';
    end if;

    select id
      into v_cihaz_id
      from stok_cihazlar
     where seri_no = any(v_seri_list)
     limit 1;
  else
    -- Seri takipsiz çıkış: model zorunlu, adet en az 1.
    if p_model_id is null then
      raise exception 'Seri takipsiz çıkışta model seçimi zorunludur.';
    end if;

    if v_adet < 1 then
      raise exception 'Cihaz adedi en az 1 olmalıdır.';
    end if;

    v_model_id := p_model_id;
  end if;

  select * into v_model
    from stok_models
   where id = v_model_id and aktif = true
   for update;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  if v_model.hazir_stok < v_adet then
    raise exception 'Hazır stok yetersiz. Mevcut: %, istenen: %.', v_model.hazir_stok, v_adet;
  end if;

  -- Fiş numarası her zaman sistem tarafından, bir kez üretilir.
  v_fatura_no := stok_next_fis_no();

  if v_seri_takip then
    update stok_cihazlar
       set durum = 'musteride',
           musteri_adi = nullif(trim(p_musteri_adi), ''),
           fatura_no = v_fatura_no
     where seri_no = any(v_seri_list);
  end if;

  update stok_models
     set hazir_stok = hazir_stok - v_adet
   where id = v_model_id;

  insert into stok_islemler (
    model_id,
    hedef,
    musteri_adi,
    not_metni,
    fatura_no,
    fatura_tarihi,
    seri_nolar,
    seri_takip
  )
  values (
    v_model_id,
    'musteriye',
    nullif(trim(p_musteri_adi), ''),
    nullif(trim(p_not), ''),
    v_fatura_no,
    v_fatura_tarihi,
    case when v_seri_takip then v_seri_list else null end,
    v_seri_takip
  )
  returning id into v_islem_id;

  -- Satış hareketi: seri takipli modda her seri için -1,
  -- seri takipsiz modda tek satır -adet. part_id bilinçli olarak null'dır.
  if v_seri_takip then
    insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id)
    select null, v_model_id, -1, 'satis', v_islem_id
      from unnest(v_seri_list) as seri;
  else
    insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id)
    values (null, v_model_id, -v_adet, 'satis', v_islem_id);
  end if;

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'adet', v_adet,
    'seri_nolar', case when v_seri_takip then to_jsonb(v_seri_list) else '[]'::jsonb end,
    'seri_no', case when v_seri_takip then v_seri_list[1] else null end,
    'cihaz_id', v_cihaz_id,
    'model_id', v_model_id,
    'fatura_no', v_fatura_no,
    'kalem_sayisi', 0
  );
end;
$$;

notify pgrst, 'reload schema';
