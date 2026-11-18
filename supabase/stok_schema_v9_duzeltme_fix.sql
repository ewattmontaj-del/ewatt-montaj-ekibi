-- supabase/stok_schema_v9_duzeltme_fix.sql
-- Stok & Üretim modülü v9: hazır cihaz düzeltmesinde sayaç kontrolü düzeltmesi.
--
-- Sorun:
--   Seri takipli düzeltmede sayaç (stok_models.hazir_stok) ile seri kayıtları
--   (stok_cihazlar) uyuşmadığında (ör. sayaç 0, seri hâlâ hazir_stok)
--   v8 fonksiyonu "Hazır stok yetersiz" hatası veriyordu.
--
-- Çözüm:
--   * Seri takipli düzeltmede sayaç şartı aranmaz; seri 'hazir_stok' ise
--     işlem devam eder ve sayaç greatest(hazir_stok - 1, 0) ile güncellenir.
--     Böylece sayaç/seri uyuşmazlığı düzeltme sırasında kendiliğinden kapanır.
--   * Seri takipsiz düzeltmede mevcut davranış korunur: hazir_stok < adet ise
--     "Hazır stok yetersiz" hatası verilir.
--
-- Yeni tablo/kolon eklenmez. Mevcut supabase/stok_schema*.sql dosyaları
-- değiştirilmez; yalnızca stok_duzeltme_yap fonksiyonu yeniden tanımlanır.
-- Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.
--
-- Not: stok_cihazlar.durum alanı text olduğu için 'duzeltildi' değeri için
-- kısıt gerekmez; yalnızca uygulama ve bu fonksiyon bu değeri kullanır.

-- v8 uygulanmadıysa gerekli kolonları güvenceye al (kolon adları korunur).
alter table stok_hareketler add column if not exists sebep text;
alter table stok_hareketler add column if not exists aciklama text;

-- ============================================================================
-- HAZIR CİHAZ DÜZELTMESİ (sayaç kontrolü seri kayıtlarına göre)
-- ----------------------------------------------------------------------------
-- p_seri_no dolu:
--   * Cihaz satırı for update ile kilitlenir.
--   * durum 'hazir_stok' değilse "Bu seri hazır stokta değil." hatası verilir.
--   * Model seri kaydından alınır; adet her zaman 1'dir.
--   * Cihaz 'duzeltildi' yapılır; sayaç greatest(hazir_stok - 1, 0) olur.
--     Sayaç 0 olsa bile işlem engellenmez (uyuşmazlık kapanır).
-- p_seri_no boş:
--   * p_model_id zorunludur, p_adet >= 1 olmalıdır.
--   * hazir_stok < p_adet ise "Hazır stok yetersiz" hatası verilir.
--   * Yalnızca modelin hazir_stok değeri p_adet kadar azaltılır.
-- Her iki durumda tek stok_hareketler kaydı (neden = 'duzeltme') yazılır.
-- stok_islemler (fiş) oluşturulmaz; stok_parts'a dokunulmaz.
-- ============================================================================
create or replace function stok_duzeltme_yap(
  p_model_id uuid,
  p_seri_no text,
  p_adet integer,
  p_sebep text,
  p_aciklama text
) returns jsonb
language plpgsql
as $$
declare
  v_model stok_models%rowtype;
  v_cihaz stok_cihazlar%rowtype;
  v_model_id uuid := p_model_id;
  v_seri text := nullif(trim(coalesce(p_seri_no, '')), '');
  v_adet integer := coalesce(p_adet, 1);
  v_sebep text := nullif(trim(coalesce(p_sebep, '')), '');
  v_aciklama text := nullif(trim(coalesce(p_aciklama, '')), '');
  v_cihaz_id uuid := null;
begin
  if v_sebep is null then
    raise exception 'Düzeltme sebebi zorunludur.';
  end if;

  if lower(v_sebep) in ('diğer', 'diger') and v_aciklama is null then
    raise exception 'Sebep "Diğer" seçildiğinde açıklama zorunludur.';
  end if;

  if v_seri is not null then
    -- Seri takipli düzeltme: önce cihaz satırını kilitle.
    v_adet := 1;

    select * into v_cihaz
      from stok_cihazlar
     where seri_no = v_seri
     for update;

    if not found then
      raise exception 'Seçilen seri no bulunamadı.';
    end if;

    if v_cihaz.durum <> 'hazir_stok' then
      raise exception 'Bu seri hazır stokta değil.';
    end if;

    v_model_id := v_cihaz.model_id;
    v_cihaz_id := v_cihaz.id;
  else
    -- Seri takipsiz düzeltme: model zorunlu, adet en az 1.
    if p_model_id is null then
      raise exception 'Seri takipsiz düzeltmede model seçimi zorunludur.';
    end if;

    if v_adet < 1 then
      raise exception 'Adet en az 1 olmalıdır.';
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

  -- Seri takipsiz düzeltmede sayaç yeterliliği zorunludur.
  -- Seri takipli düzeltmede sayaç 0 olsa bile devam edilir.
  if v_seri is null and v_model.hazir_stok < v_adet then
    raise exception 'Hazır stok yetersiz. Mevcut: %, istenen: %.', v_model.hazir_stok, v_adet;
  end if;

  if v_seri is not null then
    update stok_cihazlar
       set durum = 'duzeltildi'
     where id = v_cihaz_id;
  end if;

  -- Sayaç negatife düşmez; seri/sayaç uyuşmazlığı burada kapanır.
  update stok_models
     set hazir_stok = greatest(hazir_stok - v_adet, 0)
   where id = v_model_id;

  insert into stok_hareketler (
    part_id,
    model_id,
    miktar,
    neden,
    islem_id,
    sebep,
    aciklama
  )
  values (
    null,
    v_model_id,
    -v_adet,
    'duzeltme',
    null,
    v_sebep,
    v_aciklama
  );

  return jsonb_build_object(
    'model_id', v_model_id,
    'seri_no', v_seri,
    'cihaz_id', v_cihaz_id,
    'adet', v_adet,
    'sebep', v_sebep,
    'aciklama', v_aciklama
  );
end;
$$;

notify pgrst, 'reload schema';
