-- supabase/stok_schema_v8_duzeltme.sql
-- Stok & Üretim modülü v8: hazır cihaz düzeltmesi (kayıp / hurda / sayım farkı).
--
-- Amaç:
--   * Hazır stoktan cihazı müşteriye çıkış yapmadan düşmek.
--   * Seri takipli düzeltmede stok_cihazlar.durum = 'duzeltildi' yapmak.
--   * Seri takipsiz düzeltmede yalnızca stok_models.hazir_stok azaltmak.
--   * Her durumda stok_hareketler'e neden = 'duzeltme', sebep ve açıklama yazmak.
--   * Fiş (stok_islemler) oluşturmamak, stok_parts'a dokunmamak.
--   * Tüm işlemi tek transaction içinde yapmak.
--
-- Yeni tablo eklenmez. Mevcut supabase/stok_schema*.sql dosyaları değiştirilmez.
-- Bu dosya agent tarafından veritabanında ÇALIŞTIRILMAZ.
--
-- Not: stok_cihazlar.durum alanı text olduğu için 'duzeltildi' değeri için
-- kısıt gerekmez; yalnızca uygulama ve bu fonksiyon bu değeri kullanır.

-- ============================================================================
-- 1) HAREKET ALANLARI
-- ============================================================================
alter table stok_hareketler add column if not exists sebep text;
alter table stok_hareketler add column if not exists aciklama text;

-- ============================================================================
-- 2) HAZIR CİHAZ DÜZELTMESİ
-- ----------------------------------------------------------------------------
-- p_seri_no dolu:
--   * Cihaz satırı for update ile kilitlenir.
--   * durum 'hazir_stok' değilse "Bu seri hazır stokta değil." hatası verilir.
--   * Model seri kaydından alınır; adet her zaman 1'dir.
--   * Cihaz 'duzeltildi' yapılır, model hazir_stok 1 azaltılır.
-- p_seri_no boş:
--   * p_model_id zorunludur, p_adet >= 1 olmalıdır.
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
    -- Seri takipli düzeltme: tek cihaz.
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

  if v_model.hazir_stok < v_adet then
    raise exception 'Hazır stok yetersiz. Mevcut: %, istenen: %.', v_model.hazir_stok, v_adet;
  end if;

  if v_seri is not null then
    update stok_cihazlar
       set durum = 'duzeltildi'
     where id = v_cihaz_id;
  end if;

  update stok_models
     set hazir_stok = hazir_stok - v_adet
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
