-- supabase/stok_schema_v13_seri_standard.sql
-- EWatt seri numarası standardı: EWA-000123
--   * 10 karakter: EWA- + 6 haneli, sıfır dolgulu global sıra numarası
--   * Eski EWA-PT-... / EWA-MODEL-YYMM-#### serileri okunmaya ve aranmaya devam eder
--   * Mevcut stok_next_serial imzası korunur; yalnızca üretilen değer değişir
--
-- Supabase SQL Editor'da çalıştırın. Tablo veya kolon eklenmez.

create or replace function stok_next_serial(p_model_kodu text)
returns text language plpgsql as $$
declare
  v_sayac_kodu text := '__ewatt_global__';
  v_donem text := 'GLOBAL';
  v_sira integer;
begin
  -- p_model_kodu eski çağrılarla uyumluluk için alınır; sıra globaldir.
  -- İlk çalıştırmada mevcut EWA-###### kayıtlarının en büyüğünden devam edilir;
  -- sonraki çağrılarda sayaç satırı kilitlenerek benzersiz sıra üretilir.
  insert into stok_seri_sayac (model_kodu, yymm, son_sira)
  select
    v_sayac_kodu,
    v_donem,
    coalesce((
      select max(substring(seri_no from '^EWA-([0-9]{6})$')::integer)
      from stok_cihazlar
      where seri_no ~ '^EWA-[0-9]{6}$'
    ), 0) + 1
  on conflict (model_kodu, yymm)
  do update set son_sira = greatest(stok_seri_sayac.son_sira, excluded.son_sira) + 1
  returning son_sira into v_sira;

  return 'EWA-' || lpad(v_sira::text, 6, '0');
end;
$$;

-- Seri dizisi içeren fiş aramalarını hızlandırır (mevcut veriyi değiştirmez).
-- Kolon henüz eklenmemişse index oluşturulmaz; hata yükseltilmez.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_name = 'stok_islemler' and column_name = 'seri_nolar'
  ) then
    create index if not exists stok_islemler_seri_nolar_gin
      on stok_islemler using gin (seri_nolar);
  end if;
end $$;
