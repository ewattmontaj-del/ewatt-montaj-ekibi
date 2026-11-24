-- supabase/stok_schema_v10_parca_satis.sql
-- Stok & Üretim modülü v10: parça satışı (müşteriye parça satışı).
--
-- Amaç:
--   * Seçilen parçaları tek transaction içinde stoktan düşmek.
--   * Tek fiş (stok_islemler, hedef = 'parca_satis') oluşturmak.
--   * Her kalem için stok_islem_kalemleri ve stok_hareketler (neden = 'satis')
--     kaydı yazmak.
--   * Cihaz sayacına (stok_models.hazir_stok) ve stok_cihazlar'a dokunmamak.
--   * Kalemlerden biri için stok yetersizse tüm işlemi reddetmek.
--
-- Yeni tablo eklenmez. Mevcut supabase/stok_schema*.sql dosyaları değiştirilmez.
-- Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.

-- ============================================================================
-- 1) TESLİM EDEN ALANI
-- ============================================================================
alter table stok_islemler add column if not exists teslim_eden text;

-- ============================================================================
-- 2) FİŞ NUMARASI (önceki sürümler uygulanmadıysa da çalışsın)
-- ============================================================================
alter table stok_islemler add column if not exists fatura_no text;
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
-- 3) PARÇA SATIŞI
-- ----------------------------------------------------------------------------
-- p_kalemler: [{"part_id": "...", "miktar": 2}, ...]
--   * Her kalem için stok_parts satırı for update ile kilitlenir.
--   * miktar < 1 ise hata verilir.
--   * stok < miktar ise "Stok yetersiz: <parça adı>" hatası verilir; tüm işlem
--     geri alınır.
--   * stok_parts.stok miktar kadar azaltılır.
-- Renk bilgisi kullanılmaz; renge bağlı parçalar da renk sormadan satılır.
-- ============================================================================
create or replace function stok_parca_satis_kaydet(
  p_musteri_adi text,
  p_teslim_eden text,
  p_not text,
  p_kalemler jsonb
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_fatura_no text;
  v_fatura_tarihi date := current_date;
  v_kalem record;
  v_part stok_parts%rowtype;
  v_kalem_sayisi integer := 0;
  v_toplam_adet integer := 0;
begin
  if coalesce(trim(p_musteri_adi), '') = '' then
    raise exception 'Parça satışında müşteri adı zorunludur.';
  end if;

  if coalesce(trim(p_teslim_eden), '') = '' then
    raise exception 'Parça satışında teslim eden zorunludur.';
  end if;

  if p_kalemler is null or jsonb_typeof(p_kalemler) <> 'array' then
    raise exception 'Satış kalemleri geçersiz.';
  end if;

  if jsonb_array_length(p_kalemler) = 0 then
    raise exception 'En az bir satış kalemi girilmelidir.';
  end if;

  -- Fiş numarası her zaman sistem tarafından, bir kez üretilir.
  v_fatura_no := stok_next_fis_no();

  insert into stok_islemler (
    model_id,
    hedef,
    musteri_adi,
    not_metni,
    fatura_no,
    fatura_tarihi,
    teslim_eden
  )
  values (
    null,
    'parca_satis',
    nullif(trim(p_musteri_adi), ''),
    nullif(trim(p_not), ''),
    v_fatura_no,
    v_fatura_tarihi,
    nullif(trim(p_teslim_eden), '')
  )
  returning id into v_islem_id;

  for v_kalem in
    select (elem->>'part_id')::uuid as part_id,
           coalesce((elem->>'miktar')::integer, 0) as miktar
      from jsonb_array_elements(p_kalemler) as elem
  loop
    if v_kalem.part_id is null then
      raise exception 'Parça seçimi geçersiz.';
    end if;

    if v_kalem.miktar < 1 then
      raise exception 'Parça miktarı en az 1 olmalıdır.';
    end if;

    -- Satırı kilitle; eşzamanlı satışlarda stok eksiye düşmesin.
    select * into v_part
      from stok_parts
     where id = v_kalem.part_id
     for update;

    if not found then
      raise exception 'Seçilen parça bulunamadı.';
    end if;

    if v_part.stok < v_kalem.miktar then
      raise exception 'Stok yetersiz: %', v_part.ad;
    end if;

    insert into stok_islem_kalemleri (islem_id, part_id, miktar, renk)
    values (v_islem_id, v_kalem.part_id, v_kalem.miktar, null);

    insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id)
    values (v_kalem.part_id, null, -v_kalem.miktar, 'satis', v_islem_id);

    update stok_parts
       set stok = stok - v_kalem.miktar
     where id = v_kalem.part_id;

    v_kalem_sayisi := v_kalem_sayisi + 1;
    v_toplam_adet := v_toplam_adet + v_kalem.miktar;
  end loop;

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'kalem_sayisi', v_kalem_sayisi,
    'toplam_adet', v_toplam_adet,
    'fatura_no', v_fatura_no
  );
end;
$$;

notify pgrst, 'reload schema';
