-- supabase/stok_schema_v12_cihaz_teslim.sql
-- Stok & Üretim modülü v12: cihaz çıkışı fişinde teslim eden / düzenleyen bilgisi.
--
-- Amaç:
--   * stok_hazir_cihaz_toplu_cikis ve stok_seri_ata_ve_cikis fonksiyonlarının
--     p_teslim_eden / p_olusturan parametreli yeni sürümlerini tanımlar.
--   * Bu değerler stok_islemler.teslim_eden ve stok_islemler.olusturan alanlarına yazılır;
--     kayıtlı çıkış fişleri mapper üzerinden bu alanları okur.
--   * Yeni parametreler default null olduğundan eski (5/6 parametreli) çağrılar
--     değişiklik gerektirmeden çalışmaya devam eder.
--   * Yeni tablo/kolon eklenmez (teslim_eden v10, olusturan ana şemada mevcut).
--     Mevcut SQL dosyaları ve .env değerleri değiştirilmez.
--   * Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.

-- Eski imzalar kaldırılır: farklı parametre sayısıyla CREATE OR REPLACE yeni bir
-- overload oluşturur ve PostgREST çağrılarını belirsizleştirir. Default değerler
-- sayesinde eski çağrılar yeni fonksiyona aynen uygulanır.
drop function if exists stok_hazir_cihaz_toplu_cikis(uuid, text[], integer, text, text);
drop function if exists stok_seri_ata_ve_cikis(uuid, text[], integer, integer, text, text);

-- ============================================================================
-- 1) HAZIR CİHAZ TOPLU ÇIKIŞI (teslim eden / düzenleyen ile)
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
  p_not text,
  p_teslim_eden text default null,
  p_olusturan text default null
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

  -- v12: fişte gösterilecek teslim eden / düzenleyen bilgisi işlem kaydına yazılır.
  insert into stok_islemler (
    model_id,
    hedef,
    musteri_adi,
    not_metni,
    fatura_no,
    fatura_tarihi,
    seri_nolar,
    seri_takip,
    teslim_eden,
    olusturan
  )
  values (
    v_model_id,
    'musteriye',
    nullif(trim(p_musteri_adi), ''),
    nullif(trim(p_not), ''),
    v_fatura_no,
    v_fatura_tarihi,
    case when v_seri_takip then v_seri_list else null end,
    v_seri_takip,
    nullif(trim(coalesce(p_teslim_eden, '')), ''),
    nullif(trim(coalesce(p_olusturan, '')), '')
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

-- ============================================================================
-- 2) SERİ ATA + MÜŞTERİYE ÇIKIŞ (v12: teslim eden / düzenleyen ile)
-- ----------------------------------------------------------------------------
-- p_mevcut_seri_nolar : kullanıcının açılır listeden/barkodla seçtiği seriler
-- p_yeni_seri_adedi   : üretilecek yeni seri sayısı (adet - mevcut seri sayısı)
-- p_adet              : toplam çıkış adedi (mevcut + yeni seri sayısına eşit)
--
-- Dönen jsonb, stok_hazir_cihaz_toplu_cikis sonucuna ek olarak
-- yeni_seri_nolar dizisini içerir; arayüz bu serileri "Yeni" olarak işaretler.
-- ============================================================================
create or replace function stok_seri_ata_ve_cikis(
  p_model_id uuid,
  p_mevcut_seri_nolar text[],
  p_yeni_seri_adedi integer,
  p_adet integer,
  p_musteri_adi text,
  p_not text,
  p_teslim_eden text default null,
  p_olusturan text default null
) returns jsonb
language plpgsql
as $$
declare
  v_model stok_models%rowtype;
  v_mevcut_seri_list text[];
  v_yeni_seri_list text[] := '{}'::text[];
  v_tum_seri_list text[];
  v_yeni_seri_adedi integer := greatest(coalesce(p_yeni_seri_adedi, 0), 0);
  v_seri text;
  v_i integer;
  v_result jsonb;
begin
  if p_model_id is null then
    raise exception 'Seri atama için model seçimi zorunludur.';
  end if;

  if coalesce(trim(p_musteri_adi), '') = '' then
    raise exception 'Müşteriye çıkışta müşteri adı zorunludur.';
  end if;

  if coalesce(p_adet, 0) < 1 then
    raise exception 'Cihaz adedi en az 1 olmalıdır.';
  end if;

  if coalesce(p_yeni_seri_adedi, 0) < 0 then
    raise exception 'Yeni seri adedi negatif olamaz.';
  end if;

  -- Boş / null seri dizisini normalize et.
  v_mevcut_seri_list := array(
    select nullif(trim(elem), '')
      from unnest(coalesce(p_mevcut_seri_nolar, '{}'::text[])) as elem
     where nullif(trim(elem), '') is not null
  );

  if (select count(*) from unnest(v_mevcut_seri_list) as x)
     <> (select count(distinct x) from unnest(v_mevcut_seri_list) as x) then
    raise exception 'Aynı seri birden fazla kez seçilemez.';
  end if;

  if cardinality(v_mevcut_seri_list) + v_yeni_seri_adedi <> p_adet then
    raise exception 'Mevcut seri ile yeni seri sayısının toplamı adede eşit olmalıdır.';
  end if;

  -- Model satırını kilitle; seri takipsiz üretimde sayaç bu satırdadır.
  select * into v_model
    from stok_models
   where id = p_model_id and aktif = true
   for update;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  if v_model.hazir_stok < p_adet then
    raise exception 'Hazır stok yetersiz. Mevcut: %, istenen: %.', v_model.hazir_stok, p_adet;
  end if;

  -- Mevcut seriler fail-fast doğrulaması (toplu çıkış fonksiyonu bir kez daha kontrol eder).
  if cardinality(v_mevcut_seri_list) > 0 then
    perform 1
      from stok_cihazlar
     where seri_no = any(v_mevcut_seri_list)
     for update;

    if (select count(*) from stok_cihazlar where seri_no = any(v_mevcut_seri_list))
       <> cardinality(v_mevcut_seri_list) then
      raise exception 'Seçilen serilerden bazıları bulunamadı.';
    end if;

    if (select count(*)
          from stok_cihazlar
         where seri_no = any(v_mevcut_seri_list)
           and durum = 'hazir_stok')
       <> cardinality(v_mevcut_seri_list) then
      raise exception 'Seçilen serilerden bazıları hazır stok durumunda değil.';
    end if;

    if exists (
      select 1
        from stok_cihazlar
       where seri_no = any(v_mevcut_seri_list)
         and model_id <> p_model_id
    ) then
      raise exception 'Tüm seriler aynı modele ait olmalı.';
    end if;
  end if;

  -- Yeni seriler: sayaç artışı (stok_next_serial) ve stok_cihazlar kaydı
  -- aynı transaction içinde. Renk/olusturan bilgisi seri takipsiz üretimde yoktur.
  for v_i in 1..v_yeni_seri_adedi loop
    v_seri := stok_next_serial(v_model.kisa_ad);

    insert into stok_cihazlar (seri_no, model_id, renk, durum, olusturan)
    values (v_seri, p_model_id, null, 'hazir_stok', null);

    v_yeni_seri_list := array_append(v_yeni_seri_list, v_seri);
  end loop;

  v_tum_seri_list := v_mevcut_seri_list || v_yeni_seri_list;

  -- Toplu çıkış fonksiyonu aynı transaction içinde çağrılır. Fiş numarası,
  -- stok_islemler kaydı (teslim_eden / olusturan dahil), stok_hareketler ve
  -- hazir_stok düşümü tamamen o fonksiyon tarafından yapılır.
  v_result := stok_hazir_cihaz_toplu_cikis(
    p_model_id,
    v_tum_seri_list,
    p_adet,
    p_musteri_adi,
    p_not,
    p_teslim_eden,
    p_olusturan
  );

  return v_result || jsonb_build_object(
    'yeni_seri_nolar', to_jsonb(v_yeni_seri_list),
    'model_id', v_model.id
  );
end;
$$;

notify pgrst, 'reload schema';
