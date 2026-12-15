-- supabase/migration_v35_smd_fire_ve_ekran_ayrimi.sql
-- SMD tamamlama: sağlam/fire ayrımı + SMD/DIP ekran ayrımı desteği (v35)
-- v34'ten SONRA çalıştırılmalıdır.
--
-- Amaç:
-- 1) stok_kart_dizgi tablosuna smd_saglam_adet / smd_fire_adet kolonları (geriye dönük uyumlu)
-- 2) stok_dizgi_smd_tamamla: opsiyonel p_saglam_adet / p_fire_adet parametreleri
--    - null ise mevcut davranış: paketin tamamı sağlam
--    - verilirse: p_saglam_adet + p_fire_adet = paket.adet ve p_saglam_adet > 0 doğrulaması
--    - ara stoğa / hareket kaydına YALNIZCA sağlam adet (SMD'de üretilen kısım) eklenir
--    - fire bilgisi paket kaydına ve durum_gecmisi'ne işlenir
-- 3) Eski 3 parametreli çağrılar geriye dönük uyumlu kalır

-- ============================================================================
-- 1) KOLONLAR: smd_saglam_adet / smd_fire_adet
-- ============================================================================
alter table if exists public.stok_kart_dizgi
  add column if not exists smd_saglam_adet integer;

alter table if exists public.stok_kart_dizgi
  add column if not exists smd_fire_adet integer not null default 0;

-- Geriye dönük: eski tamamlanmış/kapatılmış kayıtlarda fire bilinmiyorsa 0 kalsın.
-- smd_saglam_adet null bırakılır (bilinmiyor) - mevcut raporlar etkilenmez.

-- ============================================================================
-- 2) SMD TAMAMLA: SAĞLAM/FIRE DESTEKLİ (eski 3 parametreli imza korunur)
-- ============================================================================
-- Eski imzayı düşürüp yenisini oluşturuyoruz (varsayılan parametreler geriye uyumlu).
drop function if exists public.stok_dizgi_smd_tamamla(text, text, text);

create or replace function public.stok_dizgi_smd_tamamla(
  p_token text,
  p_secenek text,
  p_not text default null,
  p_saglam_adet integer default null,
  p_fire_adet integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_secenek text := lower(btrim(coalesce(p_secenek, '')));
  v_yapan text;
  v_durum text;
  v_aciklama text;
  v_smd_adet integer;
  v_saglam integer;
  v_fire integer;
  v_ara_stoga_eklenecek integer;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki gecersiz.';
  end if;

  -- Yetki: dış link (anon) serbest. Oturumlu kullanıcı SMD/admin/dizgi olmalı (DIP tek başına SMD tamamlayamaz).
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_smd_step_user()
     and not public.ewatt_is_dizgi_step_user() then
    raise exception 'Bu islem icin yalnizca admin veya SMD Atolyesi yetkisi gereklidir.';
  end if;

  if v_secenek not in ('direkt', 'ara_stok') then
    raise exception 'Gecersiz SMD tamamlama secenegi.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki gecersiz.';
  end if;

  if v_kayit.durum <> 'smd_diziliyor' then
    raise exception 'Bu is paketi SMD tamamlama icin uygun durumda degil.';
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  -- Talebin ara stoktan karşılanan kısmı daha önce düşüldü; SMD hattından
  -- yalnızca kalan adet çıkar. Böylece aynı miktar iki kez ara stoğa girmez.
  v_smd_adet := greatest(0, v_kayit.adet - coalesce(v_kayit.ara_stok_karsilanan_adet, 0));

  -- Sağlam/fire: null ise mevcut davranış (tamamı sağlam).
  v_saglam := coalesce(p_saglam_adet, v_kayit.adet);
  v_fire := greatest(0, coalesce(p_fire_adet, 0));

  if p_saglam_adet is not null then
    if v_saglam <= 0 then
      raise exception 'Saglam adet 0''dan buyuk olmalidir.';
    end if;
    if v_saglam + v_fire <> v_kayit.adet then
      raise exception 'Saglam adet + arizali/fire adet paket adedine esit olmalidir (Paket: %, Girilen: %).',
        v_kayit.adet, (v_saglam + v_fire);
    end if;
  else
    -- Eski çağrılar: fire yok, tamamı sağlam.
    v_saglam := v_kayit.adet;
    v_fire := 0;
  end if;

  -- Ara stoğa yalnızca SMD'de gerçekten üretilen sağlam kısım girer.
  -- (ara_stok_karsilanan_adet zaten önceden düşülmüştü; onu tekrar eklemeyiz)
  v_ara_stoga_eklenecek := greatest(0, v_saglam - coalesce(v_kayit.ara_stok_karsilanan_adet, 0));
  -- Güvenlik: üretilen miktarı aşamaz.
  v_ara_stoga_eklenecek := least(v_ara_stoga_eklenecek, v_smd_adet);

  if v_secenek = 'direkt' then
    v_durum := 'dip_devredildi';
    if v_fire > 0 then
      v_aciklama := coalesce(
        v_not,
        format('SMD tamamlandı; %s sağlam adet doğrudan DIP dizgiye devredildi, %s adet arızalı/fire ayrıldı.', v_saglam, v_fire)
      );
    else
      v_aciklama := coalesce(v_not, 'SMD tamamlandı; tüm adet doğrudan DIP dizgiye devredildi.');
    end if;
  else
    v_durum := 'smd_ara_stokta';
    if v_fire > 0 then
      v_aciklama := coalesce(
        v_not,
        format('SMD tamamlandı; %s sağlam adet DIP ara stoğa alındı, %s adet arızalı/fire ayrıldı.', v_ara_stoga_eklenecek, v_fire)
      );
    else
      v_aciklama := coalesce(
        v_not,
        format('SMD tamamlandı; %s adet DIP ara stoğa alındı.', v_ara_stoga_eklenecek)
      );
    end if;

    if v_ara_stoga_eklenecek > 0 then
      insert into public.stok_dizgi_ara_stok (
        part_id, adet, son_takip_kodu, son_dizgi_id, aciklama, olusturan, created_at, updated_at
      ) values (
        v_kayit.part_id, v_ara_stoga_eklenecek, v_kayit.takip_kodu, v_kayit.id,
        v_aciklama, v_yapan, now(), now()
      )
      on conflict (part_id) do update set
        adet = public.stok_dizgi_ara_stok.adet + excluded.adet,
        son_takip_kodu = excluded.son_takip_kodu,
        son_dizgi_id = excluded.son_dizgi_id,
        aciklama = excluded.aciklama,
        olusturan = excluded.olusturan,
        updated_at = now();

      insert into public.stok_dizgi_ara_stok_hareketler (
        part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
      ) values (
        v_kayit.part_id, v_ara_stoga_eklenecek, 'smd_tamamlandi',
        v_kayit.takip_kodu, v_kayit.id, v_yapan
      );
    end if;
  end if;

  update public.stok_kart_dizgi
     set durum = v_durum,
         firma_notu = coalesce(v_not, firma_notu),
         smd_saglam_adet = v_saglam,
         smd_fire_adet = v_fire,
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', v_durum,
             'not', v_aciklama,
             'yapan', v_yapan,
             'saglam_adet', v_saglam,
             'fire_adet', v_fire
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

-- Geriye dönük uyumluluk: eski 3 parametreli çağrılar (p_token,p_secenek,p_not) çalışır.
revoke all on function public.stok_dizgi_smd_tamamla(text, text, text, integer, integer) from public;
grant execute on function public.stok_dizgi_smd_tamamla(text, text, text, integer, integer)
  to anon, authenticated, service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- DOĞRULAMA (Supabase SQL Editor)
-- ============================================================================
-- 1) Kolonlar:
--    select column_name, column_default from information_schema.columns
--     where table_name='stok_kart_dizgi' and column_name in ('smd_saglam_adet','smd_fire_adet');
-- 2) Eski çağrı (3 param) hâlâ çalışır:
--    -- select public.stok_dizgi_smd_tamamla('<token>', 'ara_stok', 'test');
-- 3) Yeni çağrı (fire ile):
--    -- select public.stok_dizgi_smd_tamamla('<token>', 'ara_stok', '5 adet lehim hatalı', 485, 15);

-- ============================================================================
-- 3) PORTAL FEED: smd_saglam_adet / smd_fire_adet (guvenli / idempotent)
-- ============================================================================
-- ewatt_dizgi_portal_feed ve sync fonksiyonu kolonlari acikca listeledigi icin
-- yeni SMD saglam/fire alanlari da beslemeye tasinir. Mevcut kurulumlarda tablo
-- yoksa/kolon zaten varsa bu blok guvenle atlanir.
alter table if exists public.ewatt_dizgi_portal_feed
  add column if not exists smd_saglam_adet integer;
alter table if exists public.ewatt_dizgi_portal_feed
  add column if not exists smd_fire_adet integer;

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
      part_ad, part_kod, adet, saglam_adet, dip_aktarilan_adet, dip_aktarimlari,
      smd_saglam_adet, smd_fire_adet,
      durum, firma_sorumlu, created_at, updated_at
    ) values (
      v_id, 'paket', v_paket.id, v_paket.public_token, v_paket.takip_kodu, v_paket.part_id,
      coalesce(v_ad, 'Parca'), v_kod, v_paket.adet, v_paket.saglam_adet,
      coalesce(v_paket.dip_aktarilan_adet, 0), coalesce(v_paket.dip_aktarimlari, '[]'::jsonb),
      v_paket.smd_saglam_adet, v_paket.smd_fire_adet,
      v_paket.durum, v_paket.firma_sorumlu, v_paket.created_at, now()
    )
    on conflict (id) do update set
      public_token = excluded.public_token,
      takip_kodu = excluded.takip_kodu,
      part_id = excluded.part_id,
      part_ad = excluded.part_ad,
      part_kod = excluded.part_kod,
      adet = excluded.adet,
      saglam_adet = excluded.saglam_adet,
      dip_aktarilan_adet = excluded.dip_aktarilan_adet,
      dip_aktarimlari = excluded.dip_aktarimlari,
      smd_saglam_adet = excluded.smd_saglam_adet,
      smd_fire_adet = excluded.smd_fire_adet,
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
    id, kayit_turu, part_id, part_ad, part_kod, adet, saglam_adet,
    dip_aktarilan_adet, dip_aktarimlari, smd_saglam_adet, smd_fire_adet,
    durum, takip_kodu, firma_sorumlu, created_at, updated_at
  ) values (
    v_id, 'ara_stok', v_ara.part_id, coalesce(v_ad, 'Parca'), v_kod, v_ara.adet,
    null, null, '[]'::jsonb, null, null,
    'ara_stok', v_ara.son_takip_kodu, 'DIP Ara Stok', v_ara.created_at, now()
  )
  on conflict (id) do update set
    part_ad = excluded.part_ad,
    part_kod = excluded.part_kod,
    adet = excluded.adet,
    saglam_adet = null,
    dip_aktarilan_adet = null,
    dip_aktarimlari = '[]'::jsonb,
    smd_saglam_adet = null,
    smd_fire_adet = null,
    durum = 'ara_stok',
    takip_kodu = excluded.takip_kodu,
    firma_sorumlu = 'DIP Ara Stok',
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.ewatt_dizgi_portal_feed_sync() from public;
grant execute on function public.ewatt_dizgi_portal_feed_sync() to service_role;

-- Mevcut besleme satirlarini bir kez doldur (idempotent, tablo varsa).
update public.ewatt_dizgi_portal_feed f
   set smd_saglam_adet = d.smd_saglam_adet,
       smd_fire_adet = d.smd_fire_adet
  from public.stok_kart_dizgi d
 where f.id = 'paket:' || d.id::text
   and (f.smd_saglam_adet is distinct from d.smd_saglam_adet
        or f.smd_fire_adet is distinct from d.smd_fire_adet);

notify pgrst, 'reload schema';

-- ============================================================================
-- DOGRULAMA (Supabase SQL Editor) - v35 portal feed ek
-- ============================================================================
-- 4) Portal feed kolonlari (varsa):
--    select column_name from information_schema.columns
--     where table_name='ewatt_dizgi_portal_feed'
--       and column_name in ('smd_saglam_adet','smd_fire_adet');
