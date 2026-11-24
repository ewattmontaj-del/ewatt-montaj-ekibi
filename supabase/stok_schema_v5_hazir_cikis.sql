-- supabase/stok_schema_v5_hazir_cikis.sql
-- Stok & Üretim modülü v5: hazır cihaz stoğundan müşteriye çıkış.
-- Bu fonksiyon parça düşümü YAPMAZ; yalnızca hazır cihaz / hazır stok azaltır.
-- Mevcut supabase/stok_schema.sql, stok_schema_v2_v3.sql ve
-- stok_schema_v4_fis.sql dosyaları değiştirilmez.
-- Supabase SQL Editor'da bir kez çalıştırın. (Bu dosya agent tarafından çalıştırılmaz.)

-- ============================================================================
-- 1) GEREKLİ ALANLAR VE FİŞ NUMARASI (v4 uygulanmadıysa da çalışsın)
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
-- 2) HAZIR CİHAZ ÇIKIŞI
-- ----------------------------------------------------------------------------
-- p_seri_no dolu:
--   * stok_cihazlar satırı kilitlenir (for update),
--   * durum 'hazir_stok' değilse hata verilir,
--   * model_id cihaz satırından alınır (kullanıcı modeli değiştiremez),
--   * cihaz 'musteride' yapılır,
--   * modelin hazir_stok değeri 1 azaltılır.
-- p_seri_no boş:
--   * p_model_id zorunludur,
--   * yalnızca modelin hazir_stok değeri 1 azaltılır,
--   * stok_cihazlar'a dokunulmaz.
-- Her iki durumda stok_islemler ve stok_hareketler (neden: satis,
-- part_id: null) yazılır. stok_parts'a hiçbir hareket yazılmaz.
-- ============================================================================
create or replace function stok_hazir_cihaz_cikis(
  p_model_id uuid,
  p_seri_no text,
  p_musteri_adi text,
  p_not text
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_model stok_models%rowtype;
  v_cihaz stok_cihazlar%rowtype;
  v_seri text := nullif(trim(coalesce(p_seri_no, '')), '');
  v_model_id uuid := p_model_id;
  v_cihaz_id uuid := null;
  v_fatura_no text;
  v_fatura_tarihi date := current_date;
begin
  if coalesce(trim(p_musteri_adi), '') = '' then
    raise exception 'Müşteriye çıkışta müşteri adı zorunludur.';
  end if;

  if v_seri is not null then
    -- Seri takipli çıkış: cihaz satırını kilitle ve modeli satırdan al.
    select * into v_cihaz
      from stok_cihazlar
     where seri_no = v_seri
     for update;

    if not found then
      raise exception 'Seçilen seri no bulunamadı.';
    end if;

    if v_cihaz.durum <> 'hazir_stok' then
      raise exception 'Seçilen seri hazır stok durumunda değil.';
    end if;

    v_model_id := v_cihaz.model_id;
    v_cihaz_id := v_cihaz.id;
  else
    -- Seri takipsiz çıkış: model zorunlu.
    if p_model_id is null then
      raise exception 'Seri takipsiz çıkışta model seçimi zorunludur.';
    end if;
  end if;

  select * into v_model
    from stok_models
   where id = v_model_id and aktif = true
   for update;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  if v_model.hazir_stok <= 0 then
    raise exception 'Hazır stokta satılabilir cihaz yok.';
  end if;

  -- Fiş numarası her zaman sistem tarafından üretilir.
  v_fatura_no := stok_next_fis_no();

  if v_seri is not null then
    update stok_cihazlar
       set durum = 'musteride',
           musteri_adi = nullif(trim(p_musteri_adi), ''),
           fatura_no = v_fatura_no
     where id = v_cihaz_id;
  end if;

  update stok_models
     set hazir_stok = hazir_stok - 1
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
    case when v_seri is not null then array[v_seri] else null end,
    v_seri is not null
  )
  returning id into v_islem_id;

  -- Satış hareketi model bazında yazılır; part_id bilinçli olarak null'dır.
  insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id)
  values (null, v_model_id, -1, 'satis', v_islem_id);

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'seri_no', v_seri,
    'cihaz_id', v_cihaz_id,
    'model_id', v_model_id,
    'fatura_no', v_fatura_no,
    'kalem_sayisi', 0
  );
end;
$$;

notify pgrst, 'reload schema';
