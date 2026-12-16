-- supabase/migration_v37_parca_turu_type2_soket.sql
-- Parça türlerine "Type 2 Soket (22kW)" seçeneği eklenir.
--
-- * DB'de saklanan değer (canonical): type2_soket_22kw
-- * Ekranda görünen ad: Type 2 Soket (22kW)
-- * Bu dosya, stok_parts.tur üzerinde MEVCUT bir CHECK kısıtlaması varsa onu
--   mevcut tüm değerleri KORUYARAK genişletir. Kısıtlama yoksa yeni kısıtlama
--   eklemez (mevcut verinin bozulmaması için).
-- * UPDATE/veri dönüşümü yapmaz; mevcut kayıtlar değişmez.
-- * v36 (dönüştürücü türleri) uygulanmış/uygulanmamış olsa da güvenle çalışır.
--
-- Supabase SQL Editor'da çalıştırın.

do $$
declare
  v_kisit_var_mi boolean := false;
  v_kisit record;
  v_degerler text := '';
begin
  select exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'stok_parts'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '(^|[^[:alnum:]_])tur([^[:alnum:]_]|$)'
  ) into v_kisit_var_mi;

  if not v_kisit_var_mi then
    raise notice 'stok_parts.tur üzerinde CHECK kısıtlaması yok; yeni kısıtlama eklenmedi.';
    return;
  end if;

  -- Halihazırda kayıtlı her değer korunur (mevcut verinin bozulmaması için).
  select string_agg(distinct quote_literal(tur), ', ' order by quote_literal(tur))
  into v_degerler
  from public.stok_parts
  where tur is not null;

  v_degerler :=
    coalesce(v_degerler, '') ||
    case when coalesce(v_degerler, '') = '' then '' else ', ' end ||
    $list$'kutu', 'kablo', 'devre', 'ekran', 'led', 'rfid', 'koli', 'etiket', 'donusturucu_7_4kw', 'donusturucu_22kw', 'type2_soket_22kw', 'aksesuar', 'diger',
      'Kasa', 'Kablo', 'PCB', 'Ekran', 'LED', 'RFID', 'Koli', 'Etiket', '7.4kW Dönüştürücü', '22kW Dönüştürücü', 'Type 2 Soket (22kW)', 'Aksesuar (bağımsız satış)', 'Diğer'$list$;

  for v_kisit in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'stok_parts'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '(^|[^[:alnum:]_])tur([^[:alnum:]_]|$)'
  loop
    execute format('alter table public.stok_parts drop constraint %I', v_kisit.conname);
  end loop;

  execute format(
    'alter table public.stok_parts add constraint stok_parts_tur_gecerli_degerler_check check (tur in (%s))',
    v_degerler
  );

  raise notice 'stok_parts.tur CHECK kısıtlaması güncellendi (Type 2 Soket 22kW eklendi).';
end $$;
