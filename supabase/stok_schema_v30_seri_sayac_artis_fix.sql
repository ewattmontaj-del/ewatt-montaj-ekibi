-- supabase/stok_schema_v30_seri_sayac_artis_fix.sql
-- EWatt seri numarası sayacı: +2 atlama düzeltmesi (EWA-000001, EWA-000003...).
--
-- Kök neden:
--   stok_next_serial içindeki upsert şu şekildeydi:
--     do update set son_sira = greatest(stok_seri_sayac.son_sira, excluded.son_sira) + 1
--
--   İlk çağrıdan sonra excluded.son_sira, stok_cihazlar'daki en büyük serinin bir
--   fazlasına (yani mevcut sayaca yakın bir değere) eşit olur. Formül değeri
--   greatest(sayaç, sayaç + 1) + 1 şeklinde hesapladığı için her çağrıda +2 üretir.
--   Bu yüzden seriler EWA-000001, EWA-000003, EWA-000005... diye ilerliyordu.
--
-- Düzeltme:
--   Sayaç, kendi değerinin bir fazlası ile tablodaki en büyük EWA serisinin bir
--   fazlasının büyüğüne taşınır. Böylece normal akışta tam +1 ilerler; sayaç
--   geride kalmışsa mevcut serilerin üzerinden devam eder ve numara tekrar etmez.
--
-- Ön koşul: stok_schema.sql ve stok_schema_v13_seri_standard.sql uygulanmış olmalı.
-- Supabase SQL Editor'da bir kez çalıştırın. Canlıya otomatik uygulanmaz.

create or replace function public.stok_next_serial(p_model_kodu text)
returns text language plpgsql as $$
declare
  v_sayac_kodu text := '__ewatt_global__';
  v_donem text := 'GLOBAL';
  v_sira integer;
begin
  -- p_model_kodu eski çağrılarla uyumluluk için alınır; sıra globaldir.
  insert into public.stok_seri_sayac (model_kodu, yymm, son_sira)
  select
    v_sayac_kodu,
    v_donem,
    coalesce((
      select max(substring(seri_no from '^EWA-([0-9]{6})$')::integer)
      from public.stok_cihazlar
      where seri_no ~ '^EWA-[0-9]{6}$'
    ), 0) + 1
  on conflict (model_kodu, yymm)
  do update set son_sira = greatest(
    stok_seri_sayac.son_sira + 1,
    excluded.son_sira
  )
  returning son_sira into v_sira;

  return 'EWA-' || lpad(v_sira::text, 6, '0');
end;
$$;

comment on function public.stok_next_serial(text) is
  'EWatt global seri sayacı. Her çağrıda tam +1 ilerler; sayaç gerideyse mevcut en büyük EWA serisinin üzerinden devam eder.';

notify pgrst, 'reload schema';
