-- supabase/stok_schema_v14_fis_no.sql
-- EWatt fiş numarası standardı: FIS-000058
--   * 10 karakter: FIS- + 6 haneli, sıfır dolgulu global sıra numarası
--   * Eski FIS-2026-000058 kayıtları değiştirilmez; tablolarda ve aramalarda kalır
--   * Mevcut stok_next_fis_no imzası korunur; yalnızca üretilen değer değişir
--
-- Supabase SQL Editor'da çalıştırın. Mevcut kayıtlar üzerinde UPDATE yapılmaz.

-- Önceki migration'lar uygulanmadıysa da fonksiyon derlensin.
alter table if exists stok_islemler add column if not exists fatura_no text;
alter table if exists stok_cihazlar add column if not exists fatura_no text;

create sequence if not exists stok_fis_seq start 1;

create or replace function stok_next_fis_no() returns text
language plpgsql as $$
declare
  v_max integer := 0;
  v_sira integer;
begin
  -- Hem yeni FIS-###### hem eski FIS-YYYY-###### kayıtlarının en büyük
  -- sıra numarasından devam edilir. Eski kayıtların metni değiştirilmez.
  select greatest(
    coalesce((
      select max(substring(fatura_no from '^FIS-([0-9]{6})$')::integer)
      from stok_islemler
      where fatura_no ~ '^FIS-[0-9]{6}$'
    ), 0),
    coalesce((
      select max(substring(fatura_no from '^FIS-[0-9]{4}-([0-9]{6})$')::integer)
      from stok_islemler
      where fatura_no ~ '^FIS-[0-9]{4}-[0-9]{6}$'
    ), 0),
    coalesce((
      select max(substring(fatura_no from '^FIS-([0-9]{6})$')::integer)
      from stok_cihazlar
      where fatura_no ~ '^FIS-[0-9]{6}$'
    ), 0),
    coalesce((
      select max(substring(fatura_no from '^FIS-[0-9]{4}-([0-9]{6})$')::integer)
      from stok_cihazlar
      where fatura_no ~ '^FIS-[0-9]{4}-[0-9]{6}$'
    ), 0)
  ) into v_max;

  -- Sayaç geride kaldıysa ilerlet; ilerideyse geri sarılmaz (benzersizlik korunur).
  if v_max > 0 then
    perform setval(
      'stok_fis_seq',
      greatest(v_max, (select last_value from stok_fis_seq)),
      true
    );
  end if;

  v_sira := nextval('stok_fis_seq');
  return 'FIS-' || lpad(v_sira::text, 6, '0');
end;
$$;

-- Fiş no aramalarını hızlandırır; kolon yoksa sessizce atlanır.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'stok_islemler'
      and column_name = 'fatura_no'
  ) then
    create index if not exists stok_islemler_fatura_no_idx
      on stok_islemler (fatura_no);
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'stok_cihazlar'
      and column_name = 'fatura_no'
  ) then
    create index if not exists stok_cihazlar_fatura_no_idx
      on stok_cihazlar (fatura_no);
  end if;
end $$;
