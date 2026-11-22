-- supabase/stok_schema_v11_seri_ata.sql
-- Stok & Üretim modülü v11: seri takibi kapalı üretilip hazır stoğa giren
-- cihazlara müşteri çıkışında seri numarası atanması.
--
-- Amaç:
--   * Kullanıcının seçtiği mevcut hazır seriler korunur; eksik adet kadar
--     stok_next_serial() ile yeni seri üretilir.
--   * Yeni seriler için stok_cihazlar kaydı 'hazir_stok' durumunda oluşturulur.
--   * Seri üretimi, cihaz kayıtları ve çıkış tek transaction içinde yapılır;
--     hata olursa hiçbir sayaç, seri kaydı veya fiş değişmez.
--   * Mevcut stok_hazir_cihaz_toplu_cikis fonksiyonu DEĞİŞTİRİLMEZ;
--     yeni fonksiyon onu aynı transaction içinde çağırır.
--   * Yeni tablo/kolon eklenmez. Mevcut SQL dosyaları ve .env değerleri
--     değiştirilmez. Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.

-- ============================================================================
-- 1) SERİ ATA + MÜŞTERİYE ÇIKIŞ (tek transaction)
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
  p_not text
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

  -- Mevcut RPC'ye dokunulmaz; aynı transaction içinde çağrılır.
  -- Fiş numarası, stok_islemler kaydı, stok_hareketler ve hazir_stok düşümü
  -- tamamen bu fonksiyon tarafından yapılır.
  v_result := stok_hazir_cihaz_toplu_cikis(
    p_model_id,
    v_tum_seri_list,
    p_adet,
    p_musteri_adi,
    p_not
  );

  return v_result || jsonb_build_object(
    'yeni_seri_nolar', to_jsonb(v_yeni_seri_list),
    'model_id', v_model.id
  );
end;
$$;

notify pgrst, 'reload schema';
