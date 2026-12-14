-- supabase/stok_schema_v33_dip_aktarimlari.sql
-- EWatt Kart Dizgi & Üretim: DIP AKTARIMLARINI AYRI AYRI İZLEME.
--
-- Amaç:
--   * Kısmi DIP başlangıcında ana iş paketinin `adet` değeri ASLA değişmez.
--   * Her DIP aktarımı `dip_aktarimlari` jsonb dizisinde ayrı bir kayıt olarak
--     tutulur; her aktarımın DIP ve kalite kontrol (KK) durumu bağımsızdır.
--   * Tüm aktarımlar aynı `takip_kodu` / `public_token` (aynı üretim numarası)
--     altında kalır; ikinci bir DZ numarası açılmaz.
--   * DIP ara stoktan yalnızca gerçekten aktarılan adet düşülür. Eski v28
--     akışındaki "kalanı tekrar ara stoğa ekleme" ve sahte `smd_tamamlandi`
--     hareketi kaldırılmıştır; böylece adet çift sayılmaz.
--   * Aynı aktarımın iki kez işlenmesi (çift tık / eşzamanlı istek) engellenir.
--
-- Yeni kolonlar (stok_kart_dizgi):
--   dip_aktarilan_adet integer not null default 0
--   dip_aktarimlari    jsonb  not null default '[]'::jsonb
--
-- `dip_aktarimlari` içindeki tek kayıt:
--   { no, adet, kaynak, durum, zaman, yapan, not,
--     kk_kabul_adet, kk_red_adet, kk_notu, kk_zaman, kk_yapan }
--
-- Aktarım durumları:
--   dip_devredildi → dip_diziliyor → ewatt_devredildi → kk_tamamlandi
--
-- Ön koşul: v17, v20, v23, v26, v27 ve v28 uygulanmış olmalı.
-- Canlıya otomatik uygulanmaz; Supabase SQL Editor'da bir kez çalıştırın.

-- ---------------------------------------------------------------- 1) KOLONLAR

alter table public.stok_kart_dizgi
  add column if not exists dip_aktarilan_adet integer not null default 0;
alter table public.stok_kart_dizgi
  add column if not exists dip_aktarimlari jsonb not null default '[]'::jsonb;

comment on column public.stok_kart_dizgi.dip_aktarilan_adet is
  'Şimdiye kadar DIP dizgiye aktarılan toplam adet. Ana parti adedini (adet) değiştirmez.';
comment on column public.stok_kart_dizgi.dip_aktarimlari is
  'DIP aktarım listesi; her aktarım kendi DIP/KK durumunu taşır.';

-- Portal beslemesine aktarım bilgisi taşınır (anon yalnızca bu tabloyu okur).
alter table public.ewatt_dizgi_portal_feed
  add column if not exists dip_aktarilan_adet integer;
alter table public.ewatt_dizgi_portal_feed
  add column if not exists dip_aktarimlari jsonb;

-- ------------------------------------------- 2) AKTARIM DURUMU HESAPLAMA

-- Paket durumu, aktarımların ortak noktasından türetilir. Aktarımlar boşsa
-- (henüz DIP'e girmemiş paket) mevcut durum korunur (null döner).
--
-- ÖNEMLİ: Paket yalnızca TÜM adet aktarıldığında `ewatt_devredildi` /
-- `stok_onaylandi` olur. Bir kısmı hâlâ DIP ara stokta ise paket `dip_diziliyor`
-- kalır; böylece kalan adet için yeni aktarım başlatılabilir.
create or replace function public.stok_dizgi_dip_durum_hesapla(
  p_adet integer,
  p_aktarilan integer,
  p_transferler jsonb
)
returns text
language sql
immutable
set search_path = public
as $$
  with t as (
    select
      coalesce(jsonb_array_length(p_transferler), 0) as adet_sayisi,
      coalesce(bool_and(e->>'durum' = 'kk_tamamlandi'), false) as hepsi_kk,
      coalesce(bool_and(e->>'durum' in ('ewatt_devredildi', 'kk_tamamlandi')), false) as hepsi_dip_bitti,
      coalesce(bool_or(e->>'durum' in ('dip_diziliyor', 'ewatt_devredildi', 'kk_tamamlandi')), false) as basladi
    from jsonb_array_elements(coalesce(p_transferler, '[]'::jsonb)) e
  )
  select case
    when adet_sayisi = 0 then null
    when hepsi_kk and coalesce(p_aktarilan, 0) >= coalesce(p_adet, 0) then 'stok_onaylandi'
    when hepsi_dip_bitti and coalesce(p_aktarilan, 0) >= coalesce(p_adet, 0) then 'ewatt_devredildi'
    when basladi then 'dip_diziliyor'
    else 'dip_devredildi'
  end
  from t;
$$;

revoke all on function public.stok_dizgi_dip_durum_hesapla(integer, integer, jsonb) from public;
grant execute on function public.stok_dizgi_dip_durum_hesapla(integer, integer, jsonb)
  to authenticated, service_role;

-- ------------------------------------------- 3) GEÇMİŞ AKTARIMLARI TAMAMLAMA

-- v33 öncesinde oluşmuş (veya başka bir RPC ile DIP aşamasına geçmiş) paketlerde
-- aktarım listesi boş olabilir. Geriye dönük uyumluluk için bu paketler tek bir
-- "legacy" aktarıma dönüştürülür. v33 RPC'leri aktarımı kendisi eklediği için
-- burada yalnızca liste boşken devreye girer.
create or replace function public.stok_dizgi_aktarim_legacy_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_adet integer := greatest(0, coalesce(new.adet, 0));
  v_durum text;
begin
  if new.durum in ('dip_devredildi', 'dip_diziliyor', 'ewatt_devredildi', 'stok_onaylandi')
     and coalesce(jsonb_array_length(new.dip_aktarimlari), 0) = 0
     and v_adet > 0 then
    v_durum := case
      when new.durum = 'stok_onaylandi' then 'kk_tamamlandi'
      when new.durum = 'ewatt_devredildi' then 'ewatt_devredildi'
      when new.durum = 'dip_diziliyor' then 'dip_diziliyor'
      else 'dip_devredildi'
    end;

    new.dip_aktarimlari := jsonb_build_array(
      jsonb_build_object(
        'no', 1,
        'adet', v_adet,
        'kaynak', 'legacy',
        'durum', v_durum,
        'zaman', coalesce(new.completed_at, new.updated_at, now()),
        'yapan', new.firma_sorumlu,
        'not', 'Geçmiş kayıt: tek seferde aktarılan adet',
        'kk_kabul_adet', case when v_durum = 'kk_tamamlandi' then coalesce(new.saglam_adet, 0) else null end,
        'kk_red_adet', case when v_durum = 'kk_tamamlandi' then coalesce(new.hatali_adet, 0) else null end,
        'kk_notu', case when v_durum = 'kk_tamamlandi' then new.qc_notu else null end,
        'kk_zaman', case when v_durum = 'kk_tamamlandi' then new.completed_at else null end,
        'kk_yapan', case when v_durum = 'kk_tamamlandi' then new.qc_yapan else null end
      )
    );
    new.dip_aktarilan_adet := v_adet;
    return new;
  end if;

  -- Aktarım listesi varsa toplam her zaman gerçek kayıtlardan türetilir.
  if coalesce(jsonb_array_length(new.dip_aktarimlari), 0) > 0 then
    new.dip_aktarilan_adet := coalesce(
      (
        select sum(greatest(0, coalesce((e->>'adet')::int, 0)))
          from jsonb_array_elements(new.dip_aktarimlari) e
      ),
      0
    );
  end if;

  return new;
end;
$$;

revoke all on function public.stok_dizgi_aktarim_legacy_sync() from public;

drop trigger if exists stok_dizgi_aktarim_legacy_trg on public.stok_kart_dizgi;
create trigger stok_dizgi_aktarim_legacy_trg
  before insert or update on public.stok_kart_dizgi
  for each row execute function public.stok_dizgi_aktarim_legacy_sync();

-- Mevcut DIP/KK kayıtlarını bir kez dönüştür (tetikleyici listeyi doldurur).
update public.stok_kart_dizgi
   set dip_aktarimlari = coalesce(dip_aktarimlari, '[]'::jsonb)
 where coalesce(jsonb_array_length(dip_aktarimlari), 0) = 0
   and durum in ('dip_devredildi', 'dip_diziliyor', 'ewatt_devredildi', 'stok_onaylandi');

-- ------------------------------------------------ 4) PORTAL BESLEME SENKRONİZASYONU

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
      durum, firma_sorumlu, created_at, updated_at
    ) values (
      v_id, 'paket', v_paket.id, v_paket.public_token, v_paket.takip_kodu, v_paket.part_id,
      coalesce(v_ad, 'Parça'), v_kod, v_paket.adet, v_paket.saglam_adet,
      coalesce(v_paket.dip_aktarilan_adet, 0), coalesce(v_paket.dip_aktarimlari, '[]'::jsonb),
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
    dip_aktarilan_adet, dip_aktarimlari, durum, takip_kodu, firma_sorumlu,
    created_at, updated_at
  ) values (
    v_id, 'ara_stok', v_ara.part_id, coalesce(v_ad, 'Parça'), v_kod, v_ara.adet,
    null, null, '[]'::jsonb, 'ara_stok', v_ara.son_takip_kodu, 'DIP Ara Stok',
    v_ara.created_at, now()
  )
  on conflict (id) do update set
    part_ad = excluded.part_ad,
    part_kod = excluded.part_kod,
    adet = excluded.adet,
    saglam_adet = null,
    dip_aktarilan_adet = null,
    dip_aktarimlari = '[]'::jsonb,
    durum = 'ara_stok',
    takip_kodu = excluded.takip_kodu,
    firma_sorumlu = 'DIP Ara Stok',
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.ewatt_dizgi_portal_feed_sync() from public;
grant execute on function public.ewatt_dizgi_portal_feed_sync() to service_role;

-- Mevcut besleme satırlarını bir kez doldur (idempotent).
update public.ewatt_dizgi_portal_feed f
   set dip_aktarilan_adet = coalesce(d.dip_aktarilan_adet, 0),
       dip_aktarimlari = coalesce(d.dip_aktarimlari, '[]'::jsonb)
  from public.stok_kart_dizgi d
 where f.id = 'paket:' || d.id::text
   and (f.dip_aktarilan_adet is distinct from coalesce(d.dip_aktarilan_adet, 0)
        or f.dip_aktarimlari is distinct from coalesce(d.dip_aktarimlari, '[]'::jsonb));

-- ---------------------------------------------------------------- 5) PUBLIC OKUMA

create or replace function public.stok_dizgi_public_get(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sonuc jsonb;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  select jsonb_build_object(
    'id', d.id,
    'takip_kodu', d.takip_kodu,
    'part_id', d.part_id,
    'part_ad', coalesce(p.ad, 'Parça'),
    'part_kod', p.kod,
    'adet', d.adet,
    'ara_stok_karsilanan_adet', coalesce(d.ara_stok_karsilanan_adet, 0),
    'dip_aktarilan_adet', coalesce(d.dip_aktarilan_adet, 0),
    'dip_kalan_adet', greatest(0, d.adet - coalesce(d.dip_aktarilan_adet, 0)),
    'dip_aktarimlari', coalesce(d.dip_aktarimlari, '[]'::jsonb),
    'firma_sorumlu', d.firma_sorumlu,
    'durum', d.durum,
    'saglam_adet', d.saglam_adet,
    'hatali_adet', d.hatali_adet,
    'firma_notu', d.firma_notu,
    'qc_notu', d.qc_notu,
    'qc_yapan', d.qc_yapan,
    'kk_kabul_adet', d.kk_kabul_adet,
    'kk_red_adet', d.kk_red_adet,
    'kk_red_notu', d.kk_red_notu,
    'durum_gecmisi', coalesce(d.durum_gecmisi, '[]'::jsonb),
    'created_at', d.created_at,
    'updated_at', d.updated_at,
    'completed_at', d.completed_at
  )
  into v_sonuc
  from public.stok_kart_dizgi d
  left join public.stok_parts p on p.id = d.part_id
  where d.public_token = btrim(p_token);

  if v_sonuc is null then
    raise exception 'Takip linki geçersiz.';
  end if;

  return v_sonuc;
end;
$$;

revoke all on function public.stok_dizgi_public_get(text) from public;
grant execute on function public.stok_dizgi_public_get(text)
  to anon, authenticated, service_role;

-- ------------------------------------------------- 6) AKTARIM EKLEME YARDIMCISI

-- Çağıran işlem paket satırını kilitlemiş olmalıdır. Bu fonksiyon stok düşümünü,
-- ara stok hareketini, aktarım listesini ve paket durumunu tek yerde yönetir.
-- `p_dus_adet`: DIP ara stoktan düşülecek gerçek adet (0 olabilir).
create or replace function public.stok_dizgi_dip_aktarim_ekle(
  p_id uuid,
  p_adet integer,
  p_dus_adet integer,
  p_kaynak text,
  p_yapan text,
  p_not text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_mevcut integer;
  v_kalan integer;
  v_no integer;
  v_ara public.stok_dizgi_ara_stok%rowtype;
  v_transfer jsonb;
  v_transferler jsonb;
  v_durum text;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
begin
  select * into v_kayit
    from public.stok_kart_dizgi
   where id = p_id
   for update;

  if not found then
    raise exception 'Dizgi iş paketi bulunamadı.';
  end if;

  if v_kayit.durum not in ('smd_ara_stokta', 'dip_devredildi', 'dip_diziliyor') then
    raise exception 'Bu paket DIP aktarımı için uygun durumda değil (%).', v_kayit.durum;
  end if;

  v_mevcut := greatest(0, coalesce(v_kayit.dip_aktarilan_adet, 0));
  v_kalan := greatest(0, v_kayit.adet - v_mevcut);

  if p_adet is null or p_adet <= 0 then
    raise exception 'Aktarılacak adet 0''dan büyük olmalıdır.';
  end if;

  if p_adet > v_kalan then
    raise exception 'Aktarılacak adet kalan miktarı aşıyor. Kalan: % adet.', v_kalan;
  end if;

  if p_dus_adet is null or p_dus_adet < 0 or p_dus_adet > p_adet then
    raise exception 'Ara stoktan düşülecek adet geçersiz.';
  end if;

  select coalesce(max(coalesce((e->>'no')::int, 0)), 0) + 1
    into v_no
    from jsonb_array_elements(coalesce(v_kayit.dip_aktarimlari, '[]'::jsonb)) e;

  if p_dus_adet > 0 then
    select * into v_ara
      from public.stok_dizgi_ara_stok
     where part_id = v_kayit.part_id
     for update;

    if not found then
      raise exception 'Bu paket için DIP ara stok bakiyesi bulunamadı.';
    end if;

    if v_ara.adet < p_dus_adet then
      raise exception 'DIP ara stok bakiyesi yetersiz. Beklenen: %, mevcut: %',
        p_dus_adet, v_ara.adet;
    end if;

    update public.stok_dizgi_ara_stok
       set adet = adet - p_dus_adet,
           updated_at = now()
     where part_id = v_kayit.part_id;

    insert into public.stok_dizgi_ara_stok_hareketler (
      part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
    ) values (
      v_kayit.part_id, -p_dus_adet, 'dipye_gonderildi',
      v_kayit.takip_kodu, v_kayit.id, p_yapan
    );
  end if;

  v_transfer := jsonb_build_object(
    'no', v_no,
    'adet', p_adet,
    'kaynak', coalesce(nullif(btrim(coalesce(p_kaynak, '')), ''), 'dip'),
    'durum', 'dip_devredildi',
    'zaman', now(),
    'yapan', p_yapan,
    'not', v_not,
    'kk_kabul_adet', null,
    'kk_red_adet', null,
    'kk_notu', null,
    'kk_zaman', null,
    'kk_yapan', null
  );

  v_transferler := coalesce(v_kayit.dip_aktarimlari, '[]'::jsonb) || jsonb_build_array(v_transfer);
  v_durum := public.stok_dizgi_dip_durum_hesapla(
    v_kayit.adet,
    v_mevcut + p_adet,
    v_transferler
  );

  update public.stok_kart_dizgi
     set dip_aktarimlari = v_transferler,
         dip_aktarilan_adet = v_mevcut + p_adet,
         durum = coalesce(v_durum, durum),
         completed_at = case
           when v_durum in ('dip_devredildi', 'dip_diziliyor') then null
           else completed_at
         end,
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', coalesce(v_durum, durum),
             'not', coalesce(v_not, format('DIP aktarımı #%s: %s adet DIP dizgiye aktarıldı.', v_no, p_adet)),
             'yapan', p_yapan
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return v_transfer;
end;
$$;

revoke all on function public.stok_dizgi_dip_aktarim_ekle(uuid, integer, integer, text, text, text)
  from public, anon, authenticated;
grant execute on function public.stok_dizgi_dip_aktarim_ekle(uuid, integer, integer, text, text, text)
  to service_role;

-- ------------------------------------------------- 7) AKTARIM DURUMU YARDIMCISI

-- Tek bir aktarımı ilerletir. Çağıran işlem paket satırını kilitlemiş olmalıdır.
-- `p_aktarim_no` null verilirse tek uygun bekleyen aktarım otomatik seçilir;
-- birden fazla uygun aktarım varsa hata verir (belirsiz işlem engellenir).
create or replace function public.stok_dizgi_dip_aktarim_guncelle(
  p_id uuid,
  p_aktarim_no integer,
  p_durum text,
  p_not text,
  p_yapan text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_transferler jsonb;
  v_hedef jsonb;
  v_no integer;
  v_mevcut text;
  v_aday integer;
  v_yeni_durum text;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_yapan text := nullif(btrim(coalesce(p_yapan, '')), '');
  v_hedef_adet integer;
begin
  if p_durum not in ('dip_diziliyor', 'ewatt_devredildi') then
    raise exception 'Geçersiz aktarım durumu: %', coalesce(p_durum, 'boş');
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where id = p_id
   for update;

  if not found then
    raise exception 'Dizgi iş paketi bulunamadı.';
  end if;

  v_transferler := coalesce(v_kayit.dip_aktarimlari, '[]'::jsonb);

  -- Güvenlik ağı: tetikleyiciye rağmen liste boşsa tek legacy aktarım kabul et.
  if jsonb_array_length(v_transferler) = 0 then
    v_transferler := jsonb_build_array(
      jsonb_build_object(
        'no', 1,
        'adet', v_kayit.adet,
        'kaynak', 'legacy',
        'durum', case
          when v_kayit.durum = 'stok_onaylandi' then 'kk_tamamlandi'
          when v_kayit.durum = 'ewatt_devredildi' then 'ewatt_devredildi'
          when v_kayit.durum = 'dip_diziliyor' then 'dip_diziliyor'
          else 'dip_devredildi'
        end,
        'zaman', coalesce(v_kayit.completed_at, v_kayit.updated_at, now()),
        'yapan', v_kayit.firma_sorumlu,
        'not', 'Geçmiş kayıt: tek seferde aktarılan adet'
      )
    );
  end if;

  if p_aktarim_no is not null then
    v_no := p_aktarim_no;
  else
    select count(*) into v_aday
      from jsonb_array_elements(v_transferler) e
     where case
             when p_durum = 'dip_diziliyor' then e->>'durum' = 'dip_devredildi'
             else e->>'durum' in ('dip_devredildi', 'dip_diziliyor')
           end;

    if v_aday = 0 then
      -- Çift tık / tekrar çağrı güvenliği: hedef duruma zaten ulaşmış bir
      -- aktarım varsa işlem değiştirilmeden döner.
      select coalesce((e->>'no')::int, 0)
        into v_no
        from jsonb_array_elements(v_transferler) e
       where e->>'durum' = p_durum
       order by coalesce((e->>'no')::int, 0)
       limit 1;

      if v_no is null then
        raise exception 'Bu adım için bekleyen DIP aktarımı bulunamadı.';
      end if;
    elsif v_aday > 1 then
      raise exception 'Bu pakette birden fazla bekleyen DIP aktarımı var; aktarım numarası (aktarim_no) belirtilmelidir.';
    else
      select coalesce((e->>'no')::int, 0)
        into v_no
        from jsonb_array_elements(v_transferler) e
       where case
               when p_durum = 'dip_diziliyor' then e->>'durum' = 'dip_devredildi'
               else e->>'durum' in ('dip_devredildi', 'dip_diziliyor')
             end
       limit 1;
    end if;
  end if;

  if v_no is null or v_no <= 0 then
    raise exception 'Aktarım numarası geçersiz.';
  end if;

  select e into v_hedef
    from jsonb_array_elements(v_transferler) e
   where coalesce((e->>'no')::int, 0) = v_no;

  if v_hedef is null then
    raise exception 'DIP aktarımı bulunamadı: #%', v_no;
  end if;

  v_mevcut := v_hedef->>'durum';

  if v_mevcut = 'kk_tamamlandi' then
    raise exception 'Bu DIP aktarımı için kalite kontrol zaten tamamlandı.';
  end if;

  if v_mevcut = p_durum then
    return jsonb_build_object(
      'id', v_kayit.id,
      'takip_kodu', v_kayit.takip_kodu,
      'aktarim_no', v_no,
      'durum', v_mevcut
    );
  end if;

  if not (
       (v_mevcut = 'dip_devredildi' and p_durum = 'dip_diziliyor')
    or (v_mevcut in ('dip_devredildi', 'dip_diziliyor') and p_durum = 'ewatt_devredildi')
  ) then
    raise exception 'Aktarım aşaması sırayla ilerletilmelidir. Mevcut: %, istenen: %',
      coalesce(v_mevcut, 'boş'), p_durum;
  end if;

  v_hedef_adet := greatest(0, coalesce((v_hedef->>'adet')::int, 0));

  v_transferler := (
    select coalesce(jsonb_agg(
             case
               when coalesce((e->>'no')::int, 0) = v_no then
                 e || jsonb_build_object(
                   'durum', p_durum,
                   'zaman', now(),
                   'yapan', coalesce(v_yapan, e->>'yapan'),
                   'not', coalesce(v_not, e->>'not')
                 )
               else e
             end
             order by coalesce((e->>'no')::int, 0)
           ), '[]'::jsonb)
      from jsonb_array_elements(v_transferler) e
  );

  v_yeni_durum := public.stok_dizgi_dip_durum_hesapla(
    v_kayit.adet,
    coalesce(v_kayit.dip_aktarilan_adet, 0),
    v_transferler
  );

  update public.stok_kart_dizgi
     set dip_aktarimlari = v_transferler,
         durum = coalesce(v_yeni_durum, durum),
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', coalesce(v_yeni_durum, durum),
             'not', coalesce(
               v_not,
               format('DIP aktarımı #%s · %s adet · %s', v_no, v_hedef_adet,
                 case p_durum
                   when 'dip_diziliyor' then 'dizgi başladı'
                   when 'ewatt_devredildi' then 'DIP tamamlandı, kalite kontrole gönderildi'
                   else p_durum
                 end)
             ),
             'yapan', v_yapan
           )
         ),
         completed_at = case
           when coalesce(v_yeni_durum, durum) = 'ewatt_devredildi' then now()
           when coalesce(v_yeni_durum, durum) in ('dip_devredildi', 'dip_diziliyor') then null
           else completed_at
         end,
         updated_at = now()
   where id = v_kayit.id;

  return jsonb_build_object(
    'id', v_kayit.id,
    'takip_kodu', v_kayit.takip_kodu,
    'aktarim_no', v_no,
    'durum', p_durum,
    'paket_durum', coalesce(v_yeni_durum, v_kayit.durum)
  );
end;
$$;

revoke all on function public.stok_dizgi_dip_aktarim_guncelle(uuid, integer, text, text, text)
  from public, anon;
grant execute on function public.stok_dizgi_dip_aktarim_guncelle(uuid, integer, text, text, text)
  to authenticated, service_role;

-- --------------------------------- 8) DIŞ LİNK: KISMİ DIP AKTARIMI (ADET DEĞİŞMEZ)

-- Eski 3 ve 4 parametreli sürümler kaldırılır. Böylece eski çağrılar yeni
-- varsayılanlara düşer ve v17/v28'deki eski mantığa çarpmaz.
drop function if exists public.stok_dizgi_public_update(text, text, text);
drop function if exists public.stok_dizgi_public_update(text, text, text, integer);

create or replace function public.stok_dizgi_public_update(
  p_token text,
  p_durum text,
  p_not text default null,
  p_adet integer default null,
  p_aktarim_no integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_mevcut_sira integer;
  v_hedef_sira integer;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_yapan text;
  v_onceki integer;
  v_kalan integer;
  v_secilen integer;
  v_dus integer;
  v_bekleyen integer;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki geçersiz.';
  end if;

  -- DIP tamamlandıktan / KK onayından sonra dış link salt okunur.
  if v_kayit.durum in ('ewatt_devredildi', 'stok_onaylandi') then
    raise exception 'Dizgi tamamlandı ve EWatt Şarj Montaj Ekibine devredildi. Bu link salt okunur.';
  end if;

  if p_durum not in (
    'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi',
    'dip_diziliyor', 'ewatt_devredildi'
  ) then
    raise exception 'Bu aşama dış linkten değiştirilemez: %', coalesce(p_durum, 'boş');
  end if;

  v_mevcut_sira := public.stok_dizgi_asama_sirasi(v_kayit.durum);
  v_hedef_sira := public.stok_dizgi_asama_sirasi(p_durum);

  -- SMD tamamlandıktan sonra SMD adımlarına geri dönülemez.
  if v_mevcut_sira >= public.stok_dizgi_asama_sirasi('smd_ara_stokta')
     and v_hedef_sira <= public.stok_dizgi_asama_sirasi('smd_diziliyor') then
    raise exception 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  -- ---------------- A) YENİ DIP AKTARIMI (ana `adet` DEĞİŞMEZ)
  if p_durum = 'dip_devredildi' then
    -- Aynı aşamada tekrar "başlat" çağrısı çift tık güvenliğidir; yeni aktarım
    -- açmaz. Liste boşsa (tetikleyici öncesi nadir durum) aşağıda aktarım eklenir.
    if v_kayit.durum = 'dip_devredildi'
       and coalesce(jsonb_array_length(v_kayit.dip_aktarimlari), 0) > 0 then
      return public.stok_dizgi_public_get(btrim(p_token));
    end if;

    if v_kayit.durum not in ('smd_ara_stokta', 'dip_devredildi', 'dip_diziliyor') then
      raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
        coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
    end if;

    -- Başlatılmayı bekleyen aktarım varken yeni aktarım açmak, aynı işin iki kez
    -- işlenmesine yol açabilir. Önce mevcut aktarımın başlatılması istenir.
    select count(*) into v_bekleyen
      from jsonb_array_elements(coalesce(v_kayit.dip_aktarimlari, '[]'::jsonb)) e
     where e->>'durum' = 'dip_devredildi';

    if v_bekleyen > 0 then
      raise exception 'Bu pakette başlatılmayı bekleyen bir DIP aktarımı var. Önce mevcut aktarımı DIP dizgiye alın.';
    end if;

    v_onceki := greatest(0, coalesce(v_kayit.dip_aktarilan_adet, 0));
    v_kalan := greatest(0, v_kayit.adet - v_onceki);

    if v_kalan <= 0 then
      raise exception 'Bu paketin tamamı DIP dizgiye aktarılmış.';
    end if;

    if p_adet is not null and p_adet > 0 then
      v_secilen := p_adet;
    elsif v_kayit.durum = 'smd_ara_stokta' then
      -- Eski v28 çağrıları adet vermezse kalanın tamamı aktarılır.
      v_secilen := v_kalan;
    else
      raise exception 'Yeni DIP aktarımı için adet belirtilmelidir. Kalan: % adet.', v_kalan;
    end if;

    if v_secilen > v_kalan then
      raise exception 'Seçilen adet kalan miktarı aşıyor. Kalan: % adet.', v_kalan;
    end if;

    -- Talebin ara stoktan karşılanan kısmı (C) paket oluşturulurken ara stoktan
    -- PEŞİN düşülmüştür. Bu yüzden toplam aktarılan adedin yalnızca C'yi aşan
    -- kısmı ara stoktan yeniden düşülür. Böylece hem çift düşme hem de C'nin
    -- kullanılmadan kaybolması engellenir. Kısmi aktarımlar toplandığında
    -- gerçek toplam düşüş daima (adet - C) olur.
    v_dus := greatest(0, v_onceki + v_secilen - coalesce(v_kayit.ara_stok_karsilanan_adet, 0))
           - greatest(0, v_onceki - coalesce(v_kayit.ara_stok_karsilanan_adet, 0));

    perform public.stok_dizgi_dip_aktarim_ekle(
      v_kayit.id,
      v_secilen,
      v_dus,
      'smd_ara_stok',
      v_yapan,
      coalesce(
        v_not,
        format(
          'DIP aktarımı: %s adet DIP dizgiye alındı; %s adet DIP ara stokta kaldı.',
          v_secilen,
          v_kalan - v_secilen
        )
      )
    );

    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  -- ---------------- B) AKTARIM BAZLI DIP İLERLETME
  if p_durum in ('dip_diziliyor', 'ewatt_devredildi') then
    if v_kayit.durum not in ('dip_devredildi', 'dip_diziliyor') then
      raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
        coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
    end if;

    perform public.stok_dizgi_dip_aktarim_guncelle(
      v_kayit.id, p_aktarim_no, p_durum, v_not, v_yapan
    );
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  -- ---------------- C) SMD ADIMLARI (paket düzeyi)
  if v_hedef_sira = v_mevcut_sira then
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  if not (
       (v_kayit.durum = 'gonderildi'        and p_durum = 'smd_teslim_alindi')
    or (v_kayit.durum = 'smd_teslim_alindi' and p_durum = 'smd_diziliyor')
  ) then
    raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
      coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
  end if;

  update public.stok_kart_dizgi
     set durum = p_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', p_durum,
             'not', v_not,
             'yapan', v_yapan
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

revoke all on function public.stok_dizgi_public_update(text, text, text, integer, integer) from public;
grant execute on function public.stok_dizgi_public_update(text, text, text, integer, integer)
  to anon, authenticated, service_role;

-- --------------------------------------- 9) ARA STOKTAN AKTARIM (HEDEF PAKET DESTEKLİ)

-- `p_dizgi_id` verilirse yeni paket açılmaz; aynı takip numarasına yeni bir DIP
-- aktarımı eklenir. Verilmezse eski davranış korunur (yeni paket açılır).
drop function if exists public.stok_dizgi_ara_stok_cek(uuid, integer, text, text);

create or replace function public.stok_dizgi_ara_stok_cek(
  p_part_id uuid,
  p_adet integer,
  p_firma_sorumlu text default 'DIP Dizgi',
  p_not text default null,
  p_dizgi_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bakiye public.stok_dizgi_ara_stok%rowtype;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_yapan text := coalesce(nullif(btrim(coalesce(p_firma_sorumlu, '')), ''), 'DIP Dizgi');
  v_adet integer := coalesce(p_adet, 0);
  v_kalan integer;
  v_kalan_paket integer;
  v_bekleyen integer;
  v_dus integer;
  v_ad text;
  v_kod text;
  v_transfer jsonb;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if v_adet <= 0 then
    raise exception 'Çekilecek adet 0''dan büyük olmalıdır.';
  end if;

  -- ---------------- HEDEF PAKET: aynı takip numarasına yeni aktarım
  if p_dizgi_id is not null then
    select * into v_dizgi
      from public.stok_kart_dizgi
     where id = p_dizgi_id
     for update;

    if not found then
      raise exception 'Hedef dizgi paketi bulunamadı.';
    end if;

    if v_dizgi.part_id <> p_part_id then
      raise exception 'Seçilen paket ile kart / model eşleşmiyor.';
    end if;

    if v_dizgi.durum not in ('smd_ara_stokta', 'dip_devredildi', 'dip_diziliyor') then
      raise exception 'Seçilen paket yeni DIP aktarımı için uygun durumda değil (%).', v_dizgi.durum;
    end if;

    select count(*) into v_bekleyen
      from jsonb_array_elements(coalesce(v_dizgi.dip_aktarimlari, '[]'::jsonb)) e
     where e->>'durum' = 'dip_devredildi';

    if v_bekleyen > 0 then
      raise exception 'Bu pakette başlatılmayı bekleyen bir DIP aktarımı var. Önce mevcut aktarımı DIP dizgiye alın.';
    end if;

    v_kalan_paket := greatest(0, v_dizgi.adet - greatest(0, coalesce(v_dizgi.dip_aktarilan_adet, 0)));

    if v_kalan_paket <= 0 then
      raise exception 'Bu paketin tamamı DIP dizgiye aktarılmış.';
    end if;

    if v_adet > v_kalan_paket then
      raise exception 'Çekilecek adet paketin kalan miktarını aşıyor. Kalan: % adet.', v_kalan_paket;
    end if;

    -- Ara stoktan peşin düşülmüş kısım (C) korunur; bu aktarım için yalnızca
    -- C'yi aşan adet gerçekten bakiyeden düşülür.
    v_dus := greatest(0, greatest(0, coalesce(v_dizgi.dip_aktarilan_adet, 0)) + v_adet - coalesce(v_dizgi.ara_stok_karsilanan_adet, 0))
           - greatest(0, greatest(0, coalesce(v_dizgi.dip_aktarilan_adet, 0)) - coalesce(v_dizgi.ara_stok_karsilanan_adet, 0));

    v_transfer := public.stok_dizgi_dip_aktarim_ekle(
      v_dizgi.id, v_adet, v_dus, 'ara_stok_cek', v_yapan,
      coalesce(
        v_not,
        format('DIP ara stoktan %s adet aynı takip numarasına aktarıldı.', v_adet)
      )
    );

    select adet into v_kalan from public.stok_dizgi_ara_stok where part_id = p_part_id;
    select p.ad, p.kod into v_ad, v_kod
      from public.stok_parts p where p.id = p_part_id;
    select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi.id;

    return jsonb_build_object(
      'id', v_dizgi.id,
      'takip_kodu', v_dizgi.takip_kodu,
      'public_token', v_dizgi.public_token,
      'part_id', p_part_id,
      'part_ad', coalesce(v_ad, 'Parça'),
      'part_kod', v_kod,
      'adet', v_adet,
      'kalan_bakiye', coalesce(v_kalan, 0),
      'durum', v_dizgi.durum,
      'dizgi_id', v_dizgi.id,
      'aktarim_no', coalesce((v_transfer->>'no')::int, null),
      'kalan_adet', greatest(0, v_kalan_paket - v_adet)
    );
  end if;

  -- ---------------- ESKİ DAVRANIŞ: yeni DIP paketi aç
  select * into v_bakiye
    from public.stok_dizgi_ara_stok
   where part_id = p_part_id
   for update;

  if not found then
    raise exception 'Bu kart için DIP ara stok bakiyesi bulunamadı.';
  end if;

  if v_adet > v_bakiye.adet then
    raise exception 'İstenen adet ara stok bakiyesini aşıyor. Maksimum: %', v_bakiye.adet;
  end if;

  v_kalan := v_bakiye.adet - v_adet;

  update public.stok_dizgi_ara_stok
     set adet = v_kalan,
         aciklama = coalesce(v_not, aciklama),
         updated_at = now()
   where part_id = p_part_id;

  insert into public.stok_dizgi_ara_stok_hareketler (
    part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
  ) values (
    p_part_id, -v_adet, 'dipye_gonderildi', v_bakiye.son_takip_kodu,
    v_bakiye.son_dizgi_id, v_yapan
  );

  insert into public.stok_kart_dizgi (
    part_id, adet, firma_sorumlu, durum, kaynak_ara_stok,
    ara_stok_karsilanan_adet, aciklama, dip_aktarilan_adet, dip_aktarimlari,
    durum_gecmisi
  ) values (
    p_part_id, v_adet, v_yapan, 'dip_devredildi', true, v_adet, v_not,
    v_adet,
    jsonb_build_array(
      jsonb_build_object(
        'no', 1,
        'adet', v_adet,
        'kaynak', 'ara_stok_cek',
        'durum', 'dip_devredildi',
        'zaman', now(),
        'yapan', v_yapan,
        'not', v_not,
        'kk_kabul_adet', null,
        'kk_red_adet', null,
        'kk_notu', null,
        'kk_zaman', null,
        'kk_yapan', null
      )
    ),
    jsonb_build_array(
      jsonb_build_object(
        'zaman', now(),
        'asama', 'dip_devredildi',
        'not', coalesce(v_not, format('DIP ara stoktan %s adet çekilerek DIP dizgi başlatıldı.', v_adet)),
        'yapan', v_yapan
      )
    )
  )
  returning * into v_dizgi;

  select p.ad, p.kod into v_ad, v_kod
    from public.stok_parts p where p.id = p_part_id;

  return jsonb_build_object(
    'id', v_dizgi.id,
    'takip_kodu', v_dizgi.takip_kodu,
    'public_token', v_dizgi.public_token,
    'part_id', p_part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'part_kod', v_kod,
    'adet', v_adet,
    'kalan_bakiye', v_kalan,
    'durum', 'dip_devredildi',
    'dizgi_id', v_dizgi.id,
    'aktarim_no', 1,
    'kalan_adet', 0
  );
end;
$$;

revoke all on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text, uuid)
  from public, anon;
grant execute on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text, uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------- 10) KK KABUL / RED

-- `p_aktarim_no` verilirse yalnızca o aktarımın adedi kadar doğrulama yapılır.
-- Eski 5 parametreli çağrılar korunur: tek bekleyen aktarım varsa ona uygulanır.
drop function if exists public.stok_dizgi_kk_kabul_red(uuid, integer, integer, text, text);

create or replace function public.stok_dizgi_kk_kabul_red(
  p_id uuid,
  p_kabul integer,
  p_red integer default 0,
  p_red_not text default null,
  p_yapan text default null,
  p_aktarim_no integer default null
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
  v_transferler jsonb;
  v_hedef jsonb;
  v_adet integer;
  v_no integer;
  v_durum text;
  v_bekleyen integer;
  v_toplam_kabul integer;
  v_toplam_red integer;
  v_hepsi boolean;
  v_yeni_durum text;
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

  if p_kabul is null or p_kabul <= 0 then
    raise exception 'Kabul edilen adet 0''dan büyük olmalıdır.';
  end if;

  if p_red is null or p_red < 0 then
    raise exception 'Red adedi negatif olamaz.';
  end if;

  if p_red > 0 and v_red_not is null then
    raise exception 'Red adedi varsa red notu zorunludur.';
  end if;

  v_transferler := coalesce(v_kayit.dip_aktarimlari, '[]'::jsonb);

  -- Güvenlik ağı: tetikleyiciye rağmen liste boşsa tek legacy aktarım kabul et.
  if jsonb_array_length(v_transferler) = 0 then
    v_transferler := jsonb_build_array(
      jsonb_build_object(
        'no', 1,
        'adet', v_kayit.adet,
        'kaynak', 'legacy',
        'durum', case
          when v_kayit.durum = 'stok_onaylandi' then 'kk_tamamlandi'
          when v_kayit.durum = 'ewatt_devredildi' then 'ewatt_devredildi'
          when v_kayit.durum = 'dip_diziliyor' then 'dip_diziliyor'
          else 'dip_devredildi'
        end,
        'zaman', coalesce(v_kayit.completed_at, v_kayit.updated_at, now()),
        'yapan', v_kayit.firma_sorumlu,
        'not', 'Geçmiş kayıt: tek seferde aktarılan adet'
      )
    );
  end if;

  if p_aktarim_no is not null then
    select e into v_hedef
      from jsonb_array_elements(v_transferler) e
     where coalesce((e->>'no')::int, 0) = p_aktarim_no;

    if v_hedef is null then
      raise exception 'DIP aktarımı bulunamadı: #%', p_aktarim_no;
    end if;

    v_durum := v_hedef->>'durum';
    if v_durum = 'kk_tamamlandi' then
      raise exception 'Bu DIP aktarımı için kalite kontrol zaten tamamlandı.';
    end if;
    if v_durum <> 'ewatt_devredildi' then
      raise exception 'Bu DIP aktarımı kalite kontrol için hazır değil (durum: %). Önce DIP tamamlanmalıdır.', v_durum;
    end if;

    v_adet := greatest(0, coalesce((v_hedef->>'adet')::int, 0));
    v_no := p_aktarim_no;
  else
    select count(*) into v_bekleyen
      from jsonb_array_elements(v_transferler) e
     where e->>'durum' = 'ewatt_devredildi';

    if v_bekleyen = 0 then
      raise exception 'Kalite kontrol için bekleyen DIP aktarımı bulunamadı.';
    end if;

    if v_bekleyen > 1 then
      raise exception 'Bu pakette birden fazla bekleyen DIP aktarımı var; aktarım numarası (aktarim_no) belirtilmelidir.';
    end if;

    select e into v_hedef
      from jsonb_array_elements(v_transferler) e
     where e->>'durum' = 'ewatt_devredildi'
     limit 1;

    v_adet := greatest(0, coalesce((v_hedef->>'adet')::int, 0));
    v_no := coalesce((v_hedef->>'no')::int, 1);
  end if;

  if p_kabul + p_red <> v_adet then
    raise exception 'Kabul + red adedi, aktarılan adede (%s) eşit olmalıdır.', v_adet;
  end if;

  -- Yalnızca kabul edilen adet ana stoğa girer.
  perform public.stok_hareket_ekle(v_kayit.part_id, p_kabul, 'giris', v_yapan);

  v_transferler := (
    select coalesce(jsonb_agg(
             case
               when coalesce((e->>'no')::int, 0) = v_no then
                 e || jsonb_build_object(
                   'durum', 'kk_tamamlandi',
                   'kk_kabul_adet', p_kabul,
                   'kk_red_adet', p_red,
                   'kk_notu', v_red_not,
                   'kk_zaman', now(),
                   'kk_yapan', v_yapan
                 )
               else e
             end
             order by coalesce((e->>'no')::int, 0)
           ), '[]'::jsonb)
      from jsonb_array_elements(v_transferler) e
  );

  select
    coalesce(sum(greatest(0, coalesce((e->>'kk_kabul_adet')::int, 0))), 0),
    coalesce(sum(greatest(0, coalesce((e->>'kk_red_adet')::int, 0))), 0),
    coalesce(bool_and(e->>'durum' = 'kk_tamamlandi'), false)
    into v_toplam_kabul, v_toplam_red, v_hepsi
    from jsonb_array_elements(v_transferler) e;

  v_yeni_durum := public.stok_dizgi_dip_durum_hesapla(
    v_kayit.adet,
    coalesce(v_kayit.dip_aktarilan_adet, 0),
    v_transferler
  );

  if v_yeni_durum is null then
    v_yeni_durum := v_kayit.durum;
  end if;

  update public.stok_kart_dizgi
     set durum = v_yeni_durum,
         dip_aktarimlari = v_transferler,
         saglam_adet = v_toplam_kabul,
         hatali_adet = v_toplam_red,
         kk_kabul_adet = v_toplam_kabul,
         kk_red_adet = v_toplam_red,
         kk_red_notu = coalesce(v_red_not, kk_red_notu),
         qc_notu = coalesce(v_red_not, qc_notu),
         qc_yapan = coalesce(v_yapan, qc_yapan),
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', case
               when v_yeni_durum = 'stok_onaylandi' then 'stok_onaylandi'
               else 'ewatt_devredildi'
             end,
             'not', coalesce(
               v_red_not,
               format('KK tamamlandı (DIP aktarımı #%s): %s kabul, %s red.', v_no, p_kabul, p_red)
             ),
             'yapan', v_yapan
           )
         ),
         completed_at = case
           when v_yeni_durum = 'stok_onaylandi' then now()
           else v_kayit.completed_at
         end,
         updated_at = now()
   where id = v_kayit.id;

  select p.ad into v_ad from public.stok_parts p where p.id = v_kayit.part_id;

  return jsonb_build_object(
    'id', v_kayit.id,
    'takip_kodu', v_kayit.takip_kodu,
    'part_id', v_kayit.part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'durum', v_yeni_durum,
    'aktarim_no', v_no,
    'kabul_adet', p_kabul,
    'red_adet', p_red,
    'red_not', v_red_not,
    'toplam_kabul', v_toplam_kabul,
    'toplam_red', v_toplam_red,
    'tum_aktarimlar_tamam', v_hepsi
  );
end;
$$;

revoke all on function public.stok_dizgi_kk_kabul_red(uuid, integer, integer, text, text, integer)
  from public, anon;
grant execute on function public.stok_dizgi_kk_kabul_red(uuid, integer, integer, text, text, integer)
  to authenticated, service_role;

-- Eski QC çağrıları aynı kurallara bağlı kalır (varsayılan aktarım seçimi).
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
  return public.stok_dizgi_kk_kabul_red(p_id, p_saglam, p_hatali, p_not, p_yapan, null);
end;
$$;

revoke all on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text) from public, anon;
grant execute on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
