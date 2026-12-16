-- supabase/migration_v38_parca_ad_kod_tekillik.sql
-- Parça adının tekilliği, aynı tedarikçi kodu kombinasyonunda sağlanır.
-- Aynı Parça Adı (ad) farklı Tedarikçi Firma / Kod (kod) ile tekrar kaydedilebilir (örn. BATHU / EASON).
-- Hem ad hem kod aynıysa yine engellenir.

do $$
declare
  v_kisit record;
begin
  -- stok_parts.ad üzerindeki mevcut UNIQUE kısıtlamalarını kaldır (isim değişebilir).
  for v_kisit in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'stok_parts'
      and c.contype = 'u'
      and pg_get_constraintdef(c.oid) ~* '\bad\b'
  loop
    execute format('alter table public.stok_parts drop constraint %I', v_kisit.conname);
  end loop;
end $$;

-- Tekillik: (LOWER(TRIM(ad)), COALESCE(UPPER(TRIM(kod)), ''))
create unique index if not exists stok_parts_ad_kod_tekillik_ux
  on public.stok_parts ((lower(trim(ad))), (coalesce(upper(trim(kod)), '')));
