-- supabase/stok_schema_v26_dizgi_ara_stok_ekle.sql
-- EWatt Kart Dizgi — DIP Ara Stok'a manuel adet ekleme.
--
-- Ön koşul: v17 (kart dizgi), v20 (DIP ara stok tabloları ve besleme) ve
-- v23 (KK / üretim talebi) uygulanmış olmalı.
--
-- Bu dosya yalnızca yeni bir RPC ekler; mevcut tablo, politika ve akışları
-- değiştirmez. Supabase SQL Editor'da bir kez çalıştırın.

-- ---------------------------------------------------------------- 1) RPC

create or replace function public.stok_dizgi_ara_stok_ekle(
  p_part_id uuid,
  p_adet integer,
  p_aciklama text default null,
  p_kaynak text default null,
  p_olusturan text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_adet integer := coalesce(p_adet, 0);
  v_aciklama text := nullif(btrim(coalesce(p_aciklama, '')), '');
  v_kaynak text := nullif(btrim(coalesce(p_kaynak, '')), '');
  v_olusturan text := coalesce(
    nullif(btrim(coalesce(p_olusturan, '')), ''),
    v_kaynak,
    'EWatt'
  );
  v_not text;
  v_yeni_bakiye integer;
  v_ad text;
  v_kod text;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if p_part_id is null then
    raise exception 'Kart / model seçimi zorunludur.';
  end if;

  if v_adet <= 0 then
    raise exception 'Eklenecek adet 0''dan büyük olmalıdır.';
  end if;

  select p.ad, p.kod into v_ad, v_kod
    from public.stok_parts p
   where p.id = p_part_id;

  if not found then
    raise exception 'Seçilen kart / model bulunamadı.';
  end if;

  v_not := case
    when v_kaynak is not null and v_aciklama is not null then v_kaynak || ' — ' || v_aciklama
    when v_kaynak is not null then v_kaynak
    else v_aciklama
  end;

  insert into public.stok_dizgi_ara_stok (
    part_id, adet, aciklama, olusturan
  ) values (
    p_part_id, v_adet, v_not, v_olusturan
  )
  on conflict (part_id) do update set
    adet = public.stok_dizgi_ara_stok.adet + excluded.adet,
    aciklama = coalesce(excluded.aciklama, public.stok_dizgi_ara_stok.aciklama),
    olusturan = excluded.olusturan,
    updated_at = now()
  returning adet into v_yeni_bakiye;

  insert into public.stok_dizgi_ara_stok_hareketler (
    part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
  ) values (
    p_part_id, v_adet, 'duzeltme', null, null, v_olusturan
  );

  return jsonb_build_object(
    'part_id', p_part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'part_kod', v_kod,
    'eklenen_adet', v_adet,
    'yeni_bakiye', v_yeni_bakiye
  );
end;
$$;

-- ---------------------------------------------------------------- 2) YETKİLER

revoke all on function public.stok_dizgi_ara_stok_ekle(uuid, integer, text, text, text) from public;
grant execute on function public.stok_dizgi_ara_stok_ekle(uuid, integer, text, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
