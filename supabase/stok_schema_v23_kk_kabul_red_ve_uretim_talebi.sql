-- supabase/stok_schema_v23_kk_kabul_red_ve_uretim_talebi.sql
-- EWatt Kart Dizgi & Üretim: akıllı üretim talebi + KK kabul/red adetleri.
--
-- Ön koşul: v16, v17, v18/v19, v20 ve v21 uygulanmış olmalı.
-- Mevcut iş paketlerinin durumları değiştirilmez; yalnızca yeni kolonlar,
-- iki yeni RPC ve portal beslemesindeki net tamamlanan adet desteği eklenir.
--
-- Supabase SQL Editor'da bir kez çalıştırın.

-- ---------------------------------------------------------------- 1) KOLONLAR

alter table public.stok_kart_dizgi
  add column if not exists kk_kabul_adet integer,
  add column if not exists kk_red_adet integer,
  add column if not exists kk_red_notu text;

comment on column public.stok_kart_dizgi.kk_kabul_adet is
  'Kalite kontrolde kabul edilen ve ana stoğa giriş yapılan adet.';
comment on column public.stok_kart_dizgi.kk_red_adet is
  'Kalite kontrolde hatalı/revizyon nedeniyle red edilen adet.';
comment on column public.stok_kart_dizgi.kk_red_notu is
  'Red edilen adet için zorunlu açıklama.';

-- Portal özetindeki "Tamamlanan / Ana Stoğa Alınan" kartı gerçek kabul
-- adedini gösterebilsin diye beslemeye net sağlam adet taşınır.
alter table public.ewatt_dizgi_portal_feed
  add column if not exists saglam_adet integer;

-- ------------------------------------------------- 2) BESLEME SENKRONİZASYONU

create or replace function public.ewatt_dizgi_portal_feed_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paket public.stok_kart_dizgi%rowtype;
  v_ara public.stok_dizgi_ara_stok%rowtype;
  v_ad text;
  v_kod text;
  v_id text;
begin
  if tg_table_name = 'stok_kart_dizgi' then
    if tg_op = 'DELETE' then
      delete from public.ewatt_dizgi_portal_feed where id = 'paket:' || old.id::text;
      return old;
    end if;

    v_paket := new;
    select p.ad, p.kod into v_ad, v_kod
      from public.stok_parts p where p.id = v_paket.part_id;
    v_id := 'paket:' || v_paket.id::text;

    insert into public.ewatt_dizgi_portal_feed (
      id, kayit_turu, dizgi_id, public_token, takip_kodu, part_id,
      part_ad, part_kod, adet, saglam_adet, durum, firma_sorumlu, created_at, updated_at
    ) values (
      v_id, 'paket', v_paket.id, v_paket.public_token, v_paket.takip_kodu, v_paket.part_id,
      coalesce(v_ad, 'Parça'), v_kod, v_paket.adet, v_paket.saglam_adet, v_paket.durum,
      v_paket.firma_sorumlu, v_paket.created_at, now()
    )
    on conflict (id) do update set
      public_token = excluded.public_token,
      takip_kodu = excluded.takip_kodu,
      part_id = excluded.part_id,
      part_ad = excluded.part_ad,
      part_kod = excluded.part_kod,
      adet = excluded.adet,
      saglam_adet = excluded.saglam_adet,
      durum = excluded.durum,
      firma_sorumlu = excluded.firma_sorumlu,
      updated_at = now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    delete from public.ewatt_dizgi_portal_feed where id = 'ara_stok:' || old.part_id::text;
    return old;
  end if;

  v_ara := new;
  select p.ad, p.kod into v_ad, v_kod
    from public.stok_parts p where p.id = v_ara.part_id;
  v_id := 'ara_stok:' || v_ara.part_id::text;

  insert into public.ewatt_dizgi_portal_feed (
    id, kayit_turu, part_id, part_ad, part_kod, adet, saglam_adet, durum,
    takip_kodu, firma_sorumlu, created_at, updated_at
  ) values (
    v_id, 'ara_stok', v_ara.part_id, coalesce(v_ad, 'Parça'), v_kod, v_ara.adet,
    null, 'ara_stok', v_ara.son_takip_kodu, 'DIP Ara Stok', v_ara.created_at, now()
  )
  on conflict (id) do update set
    part_ad = excluded.part_ad,
    part_kod = excluded.part_kod,
    adet = excluded.adet,
    saglam_adet = null,
    durum = 'ara_stok',
    takip_kodu = excluded.takip_kodu,
    firma_sorumlu = 'DIP Ara Stok',
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.ewatt_dizgi_portal_feed_sync() from public;
grant execute on function public.ewatt_dizgi_portal_feed_sync() to service_role;

-- Mevcut onaylı paketlerin net adedini bir kez doldur (idempotent).
update public.ewatt_dizgi_portal_feed f
   set saglam_adet = d.saglam_adet
  from public.stok_kart_dizgi d
 where f.id = 'paket:' || d.id::text
   and f.saglam_adet is distinct from d.saglam_adet;

-- --------------------------------------------- 3) KK KABUL / RED ONAYI (ADMIN)

create or replace function public.stok_dizgi_kk_kabul_red(
  p_id uuid,
  p_kabul integer,
  p_red integer default 0,
  p_red_not text default null,
  p_yapan text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_yapan text := nullif(btrim(coalesce(p_yapan, '')), '');
  v_red_not text := nullif(btrim(coalesce(p_red_not, '')), '');
  v_ad text;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where id = p_id
   for update;

  if not found then
    raise exception 'Dizgi iş paketi bulunamadı.';
  end if;

  if v_kayit.durum <> 'ewatt_devredildi' then
    raise exception 'Bu iş kalite kontrol onayı için hazır değil.';
  end if;

  if p_kabul is null or p_kabul <= 0 then
    raise exception 'Kabul edilen adet 0''dan büyük olmalıdır.';
  end if;

  if p_red is null or p_red < 0 then
    raise exception 'Red adedi negatif olamaz.';
  end if;

  if p_kabul + p_red <> v_kayit.adet then
    raise exception 'Kabul + red adedi, iş paketi adedine (%s) eşit olmalıdır.', v_kayit.adet;
  end if;

  if p_red > 0 and v_red_not is null then
    raise exception 'Red adedi varsa red notu zorunludur.';
  end if;

  -- Tek transaction: yalnızca kabul adedi kadar ana stok girişi.
  perform public.stok_hareket_ekle(v_kayit.part_id, p_kabul, 'giris', v_yapan);

  select p.ad into v_ad from public.stok_parts p where p.id = v_kayit.part_id;

  update public.stok_kart_dizgi
     set durum = 'stok_onaylandi',
         saglam_adet = p_kabul,
         hatali_adet = p_red,
         kk_kabul_adet = p_kabul,
         kk_red_adet = p_red,
         kk_red_notu = v_red_not,
         qc_notu = v_red_not,
         qc_yapan = v_yapan,
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', 'stok_onaylandi',
             'not', coalesce(v_red_not, format('KK tamamlandı: %s kabul, %s red.', p_kabul, p_red)),
             'yapan', v_yapan
           )
         ),
         completed_at = now(),
         updated_at = now()
   where id = v_kayit.id;

  return jsonb_build_object(
    'id', v_kayit.id,
    'takip_kodu', v_kayit.takip_kodu,
    'part_id', v_kayit.part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'durum', 'stok_onaylandi',
    'kabul_adet', p_kabul,
    'red_adet', p_red,
    'red_not', v_red_not
  );
end;
$$;

-- Eski QC çağrıları da aynı kurallara bağlanır (toplam eşitliği + red notu).
create or replace function public.stok_dizgi_qc_onayla(
  p_id uuid,
  p_saglam integer,
  p_hatali integer default 0,
  p_not text default null,
  p_yapan text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.stok_dizgi_kk_kabul_red(p_id, p_saglam, p_hatali, p_not, p_yapan);
end;
$$;

revoke all on function public.stok_dizgi_kk_kabul_red(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.stok_dizgi_kk_kabul_red(uuid, integer, integer, text, text)
  to authenticated, service_role;

revoke all on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  to authenticated, service_role;

-- --------------------------------------- 4) AKILLI ÜRETİM TALEBİ (DIP + SMD)

create or replace function public.stok_dizgi_uretim_talebi(
  p_part_id uuid,
  p_adet integer,
  p_firma_sorumlu text default 'DIP Dizgi',
  p_not text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ara_adet integer := 0;
  v_son_kod text;
  v_son_id uuid;
  v_dip_adet integer;
  v_smd_adet integer;
  v_kalan integer;
  v_yapan text := coalesce(nullif(btrim(coalesce(p_firma_sorumlu, '')), ''), 'DIP Dizgi');
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_dip_paket public.stok_kart_dizgi%rowtype;
  v_smd_paket public.stok_kart_dizgi%rowtype;
  v_ad text;
  v_kod text;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if p_adet is null or p_adet <= 0 then
    raise exception 'Talep adedi 0''dan büyük olmalıdır.';
  end if;

  -- Bakiye satırı kilitlenir: aynı karta gelen eşzamanlı talepler çakışmaz.
  select adet, son_takip_kodu, son_dizgi_id
    into v_ara_adet, v_son_kod, v_son_id
    from public.stok_dizgi_ara_stok
   where part_id = p_part_id
   for update;

  if not found then
    v_ara_adet := 0;
  end if;

  v_dip_adet := least(p_adet, v_ara_adet);
  v_smd_adet := p_adet - v_dip_adet;
  v_kalan := v_ara_adet - v_dip_adet;

  if v_dip_adet > 0 then
    update public.stok_dizgi_ara_stok
       set adet = v_kalan,
           aciklama = coalesce(v_not, aciklama),
           updated_at = now()
     where part_id = p_part_id;

    insert into public.stok_dizgi_ara_stok_hareketler (
      part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
    ) values (
      p_part_id, -v_dip_adet, 'dipye_gonderildi', v_son_kod, v_son_id, v_yapan
    );

    insert into public.stok_kart_dizgi (
      part_id, adet, firma_sorumlu, durum, kaynak_ara_stok, aciklama, durum_gecmisi
    ) values (
      p_part_id, v_dip_adet, v_yapan, 'dip_devredildi', true, v_not,
      jsonb_build_array(
        jsonb_build_object(
          'zaman', now(),
          'asama', 'dip_devredildi',
          'not', coalesce(v_not, format('Üretim talebi: %s adet DIP ara stoktan karşılandı.', v_dip_adet)),
          'yapan', v_yapan
        )
      )
    )
    returning * into v_dip_paket;
  end if;

  if v_smd_adet > 0 then
    insert into public.stok_kart_dizgi (
      part_id, adet, firma_sorumlu, durum, kaynak_ara_stok, aciklama, durum_gecmisi
    ) values (
      p_part_id, v_smd_adet, v_yapan, 'gonderildi', false, v_not,
      jsonb_build_array(
        jsonb_build_object(
          'zaman', now(),
          'asama', 'gonderildi',
          'not', coalesce(v_not, format('Üretim talebi: ara stok yetersiz; %s adet SMD dizgi başlatıldı.', v_smd_adet)),
          'yapan', v_yapan
        )
      )
    )
    returning * into v_smd_paket;
  end if;

  select p.ad, p.kod into v_ad, v_kod
    from public.stok_parts p where p.id = p_part_id;

  return jsonb_build_object(
    'part_id', p_part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'part_kod', v_kod,
    'istenen_adet', p_adet,
    'dip_adet', v_dip_adet,
    'smd_adet', v_smd_adet,
    'kalan_ara_stok', v_kalan,
    'dip_takip_kodu', v_dip_paket.takip_kodu,
    'smd_takip_kodu', v_smd_paket.takip_kodu
  );
end;
$$;

revoke all on function public.stok_dizgi_uretim_talebi(uuid, integer, text, text) from public, anon;
grant execute on function public.stok_dizgi_uretim_talebi(uuid, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
