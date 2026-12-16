-- supabase/migration_v36_parca_turu_donusturucu.sql
-- Par?a t?rlerine "7.4kW D?n??t?r?c?" ve "22kW D?n??t?r?c?" se?enekleri eklenir.
--
-- * DB'de saklanan de?erler (canonical): donusturucu_7_4kw, donusturucu_22kw
-- * Ekranda g?r?nen adlar: 7.4kW D?n??t?r?c?, 22kW D?n??t?r?c?
-- * Bu dosya, stok_parts.tur ?zerinde MEVCUT bir CHECK k?s?tlamas? varsa onu
--   mevcut t?m de?erleri KORUYARAK geni?letir. K?s?tlama yoksa yeni k?s?tlama
--   eklemez (mevcut verinin bozulmamas? i?in).
-- * UPDATE/veri d?n???m? yapmaz; mevcut kay?tlar de?i?mez.
--
-- Supabase SQL Editor'da ?al??t?r?n.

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
    raise notice 'stok_parts.tur ?zerinde CHECK k?s?tlamas? yok; yeni k?s?tlama eklenmedi.';
    return;
  end if;

  -- Halihaz?rda kay?tl? her de?er korunur (mevcut verinin bozulmamas? i?in).
  select string_agg(distinct quote_literal(tur), ', ' order by quote_literal(tur))
  into v_degerler
  from public.stok_parts
  where tur is not null;

  v_degerler :=
    coalesce(v_degerler, '') ||
    case when coalesce(v_degerler, '') = '' then '' else ', ' end ||
    $list$'kutu', 'kablo', 'devre', 'ekran', 'led', 'rfid', 'koli', 'etiket', 'donusturucu_7_4kw', 'donusturucu_22kw', 'type2_soket_22kw', 'aksesuar', 'diger',
      'Kasa', 'Kablo', 'PCB', 'Ekran', 'LED', 'RFID', 'Koli', 'Etiket', '7.4kW D?n??t?r?c?', '22kW D?n??t?r?c?', 'Aksesuar (ba??ms?z sat??)', 'Di?er'$list$;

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

  raise notice 'stok_parts.tur CHECK k?s?tlamas? g?ncellendi (7.4kW/22kW D?n??t?r?c? eklendi).';
end $$;

