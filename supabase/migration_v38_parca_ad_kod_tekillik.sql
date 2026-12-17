-- supabase/migration_v38_parca_ad_kod_tekillik.sql
-- Parça adının tekilliği, parça türü ve tedarikçi kodu kombinasyonunda sağlanır.
-- Aynı Parça Adı (ad) farklı Parça Türü (tur) veya farklı Tedarikçi Firma / Kod (kod) ile
-- tekrar kaydedilebilir (örn. PT-22E / PCBA Kart ve PT-22E / 22kW Dönüştürücü; BATHU / EASON).
-- Ad + tür + kod aynıysa yine engellenir.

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

-- Önceki sürümde oluşturulmuş (ad, kod) indeksi kaldır; aksi halde aşağıdaki
-- "if not exists" yeni 3 kolonlu tanımı atlar ve aynı türdeki kayıtlar engellenir.
drop index if exists public.stok_parts_ad_kod_tekillik_ux;

-- Tekillik: (LOWER(TRIM(ad)), LOWER(TRIM(tur)), COALESCE(UPPER(TRIM(kod)), ''))
create unique index if not exists stok_parts_ad_kod_tekillik_ux
  on public.stok_parts (
    (lower(trim(ad))),
    (lower(trim(tur))),
    (coalesce(upper(trim(kod)), ''))
  );
