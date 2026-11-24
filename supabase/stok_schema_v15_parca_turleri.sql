-- supabase/stok_schema_v15_parca_turleri.sql
-- EWatt parça türleri: ekran adlarının endüstriyel standarda geçişi.
--   * DB'de saklanan değerler DEĞİŞMEZ: kutu, devre, diger olduğu gibi kalır.
--   * Uygulama bunları sırasıyla Kasa, PCB, Diğer olarak gösterir.
--   * Bu dosya yalnızca stok_parts.tur üzerinde MEVCUT bir CHECK kısıtlaması
--     varsa onu koruyacak şekilde genişletir; kısıtlama yoksa YENİ kısıtlama
--     eklemez (mevcut verinin bozulmaması için).
--
-- Supabase SQL Editor'da çalıştırın. UPDATE/veri dönüşümü yapılmaz.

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

  -- Halihazırda kayıtlı her değer korunur; ardından standart DB değerleri ve
  -- olası ekran/alias değerleri eklenir.
  select string_agg(distinct quote_literal(tur), ', ' order by quote_literal(tur))
  into v_degerler
  from public.stok_parts
  where tur is not null;

  v_degerler :=
    coalesce(v_degerler, '') ||
    case when coalesce(v_degerler, '') = '' then '' else ', ' end ||
    $list$'kutu', 'kablo', 'devre', 'ekran', 'led', 'rfid', 'koli', 'etiket', 'aksesuar', 'diger',
      'Kasa', 'Kablo', 'PCB', 'Ekran', 'LED', 'RFID', 'Koli', 'Etiket', 'Aksesuar (bağımsız satış)', 'Diğer'$list$;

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
end $$;
