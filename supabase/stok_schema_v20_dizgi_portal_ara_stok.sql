-- supabase/stok_schema_v20_dizgi_portal_ara_stok.sql
-- EWatt Dizgi Atölyesi + SMD → DIP Ara Stok bakiyesi ve kısmi adet çekme.
--
-- Ön koşul: v16 (stok_parts.kod), v17 (kart dizgi), v18/v19 (güvenlik) uygulanmış olmalı.
-- Mevcut ?dizgi=TOKEN linkleri ve QC onayı değiştirilmez; yalnızca yeni durum,
-- yeni tablolar, yeni RPC'ler ve canlı besleme eklenir.
--
-- Supabase SQL Editor'da bir kez çalıştırın.

-- ---------------------------------------------------------------- 0) DİZGİ ATÖLYESİ ROLLERİ
-- Dizgi hesabı yalnızca SMD/DIP adımlarını ilerletebilir; QC ve ara stok çekme
-- admin'de kalır. Onaylanmamış dizgi hesapları yetki alamaz.

create or replace function public.ewatt_is_dizgi_user()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' then
    return true;
  end if;
  if auth.uid() is null or to_regclass('public.profiles') is null then
    return false;
  end if;
  return exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and p.approval_status = 'approved'
       and lower(btrim(coalesce(p.role, ''))) in ('dizgi', 'dizgi atölyesi')
  );
end;
$$;

revoke all on function public.ewatt_is_dizgi_user() from public, anon;
grant execute on function public.ewatt_is_dizgi_user() to authenticated, service_role;

-- Kayıt tetikleyicisi 'dizgi' görevini de kabul etsin; aksi halde yeni
-- Dizgi Atölyesi başvuruları sessizce 'Montaj Ekibi' olarak yazılır.
create or replace function public.ewatt_sync_auth_user_to_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if to_regclass('public.profiles') is null then
    raise notice 'on_auth_user_sync: profiles tablosu yok; profil satiri olusturulmadi.';
    return new;
  end if;

  if (select count(*) from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name in ('id', 'email', 'full_name', 'role', 'avatar',
                            'approval_status', 'is_founder')) < 7 then
    raise notice 'on_auth_user_sync: profiles kolonlari eksik; profil satiri olusturulmadi.';
    return new;
  end if;

  if exists (select 1 from public.profiles where id = new.id) then
    update public.profiles set email = new.email where id = new.id;
  else
    insert into public.profiles (id, email, full_name, role, avatar, approval_status, is_founder)
    values (
      new.id,
      new.email,
      coalesce(new.raw_user_meta_data->>'full_name', ''),
      case
        when coalesce(new.raw_user_meta_data->>'role', 'Montaj Ekibi') in ('Montaj Ekibi', 'Müdür', 'dizgi')
          then coalesce(new.raw_user_meta_data->>'role', 'Montaj Ekibi')
        else 'Montaj Ekibi'
      end,
      new.raw_user_meta_data->>'avatar',
      'pending',
      false
    );
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_sync on auth.users;
create trigger on_auth_user_sync
after insert or update of email on auth.users
for each row execute function public.ewatt_sync_auth_user_to_profile();

-- ---------------------------------------------------------------- 1) YENİ DURUM

alter table public.stok_kart_dizgi
  drop constraint if exists stok_kart_dizgi_durum_check;
alter table public.stok_kart_dizgi
  add constraint stok_kart_dizgi_durum_check
  check (durum in (
    'gonderildi', 'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi',
    'dip_diziliyor', 'ewatt_devredildi', 'stok_onaylandi', 'smd_ara_stokta'
  ));

alter table public.stok_kart_dizgi
  add column if not exists kaynak_ara_stok boolean not null default false;

-- Ara stoktan çekilen yeni DIP paketinin admin notu için kullanılır.
alter table public.stok_kart_dizgi
  add column if not exists aciklama text;

create or replace function public.stok_dizgi_asama_sirasi(p_durum text)
returns integer
language plpgsql
immutable
set search_path = public
as $$
begin
  return case p_durum
    when 'gonderildi'        then 0
    when 'smd_teslim_alindi' then 1
    when 'smd_diziliyor'     then 2
    when 'dip_devredildi'    then 3
    when 'dip_diziliyor'     then 4
    when 'ewatt_devredildi'  then 5
    when 'stok_onaylandi'    then 6
    -- Terminal durum: bu iş paketi ara stoğa alınmıştır; yeni bir DIP paketi açılır.
    when 'smd_ara_stokta'    then 7
    else -1
  end;
end;
$$;

-- ---------------------------------------------------------------- 2) ARA STOK TABLOLARI

create table if not exists public.stok_dizgi_ara_stok (
  part_id uuid primary key references public.stok_parts(id) on delete cascade,
  adet integer not null default 0 check (adet >= 0),
  son_takip_kodu text,
  son_dizgi_id uuid,
  aciklama text,
  olusturan text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.stok_dizgi_ara_stok is
  'SMD''si tamamlanmış ve DIP dizgiyi bekleyen kart adedi (ürün/kart bazında).';

create table if not exists public.stok_dizgi_ara_stok_hareketler (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.stok_parts(id) on delete cascade,
  miktar integer not null check (miktar <> 0),
  neden text not null check (neden in ('smd_tamamlandi', 'dipye_gonderildi', 'duzeltme')),
  takip_kodu text,
  dizgi_id uuid,
  olusturan text,
  created_at timestamptz not null default now()
);

create index if not exists stok_dizgi_ara_stok_hareket_part_idx
  on public.stok_dizgi_ara_stok_hareketler (part_id, created_at desc);

create or replace function public.stok_dizgi_ara_stok_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists stok_dizgi_ara_stok_touch_trg on public.stok_dizgi_ara_stok;
create trigger stok_dizgi_ara_stok_touch_trg
  before update on public.stok_dizgi_ara_stok
  for each row execute function public.stok_dizgi_ara_stok_touch();

-- ---------------------------------------------------------------- 3) PORTALE ÖZEL CANLI BESLEME
-- Anon yalnızca bu tabloyu okur. Ana stok, müşteri, sipariş ve teknik servis
-- tablolarına erişim yoktur; public_token yalnızca aktif dizgi paketlerinde bulunur.

create table if not exists public.ewatt_dizgi_portal_feed (
  id text primary key,
  kayit_turu text not null check (kayit_turu in ('paket', 'ara_stok')),
  dizgi_id uuid,
  public_token text,
  takip_kodu text,
  part_id uuid not null,
  part_ad text not null,
  part_kod text,
  adet integer not null default 0,
  durum text,
  firma_sorumlu text,
  created_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists ewatt_dizgi_portal_feed_tur_idx
  on public.ewatt_dizgi_portal_feed (kayit_turu, updated_at desc);

alter table public.ewatt_dizgi_portal_feed enable row level security;
drop policy if exists ewatt_v20_portal_feed_read on public.ewatt_dizgi_portal_feed;
create policy ewatt_v20_portal_feed_read
  on public.ewatt_dizgi_portal_feed
  for select to anon, authenticated, service_role
  using (true);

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
      part_ad, part_kod, adet, durum, firma_sorumlu, created_at, updated_at
    ) values (
      v_id, 'paket', v_paket.id, v_paket.public_token, v_paket.takip_kodu, v_paket.part_id,
      coalesce(v_ad, 'Parça'), v_kod, v_paket.adet, v_paket.durum,
      v_paket.firma_sorumlu, v_paket.created_at, now()
    )
    on conflict (id) do update set
      public_token = excluded.public_token,
      takip_kodu = excluded.takip_kodu,
      part_id = excluded.part_id,
      part_ad = excluded.part_ad,
      part_kod = excluded.part_kod,
      adet = excluded.adet,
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
    id, kayit_turu, part_id, part_ad, part_kod, adet, durum, takip_kodu,
    firma_sorumlu, created_at, updated_at
  ) values (
    v_id, 'ara_stok', v_ara.part_id, coalesce(v_ad, 'Parça'), v_kod, v_ara.adet,
    'ara_stok', v_ara.son_takip_kodu, 'DIP Ara Stok', v_ara.created_at, now()
  )
  on conflict (id) do update set
    part_ad = excluded.part_ad,
    part_kod = excluded.part_kod,
    adet = excluded.adet,
    takip_kodu = excluded.takip_kodu,
    durum = 'ara_stok',
    firma_sorumlu = 'DIP Ara Stok',
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists ewatt_dizgi_portal_feed_paket_trg on public.stok_kart_dizgi;
create trigger ewatt_dizgi_portal_feed_paket_trg
  after insert or update or delete on public.stok_kart_dizgi
  for each row execute function public.ewatt_dizgi_portal_feed_sync();

drop trigger if exists ewatt_dizgi_portal_feed_ara_trg on public.stok_dizgi_ara_stok;
create trigger ewatt_dizgi_portal_feed_ara_trg
  after insert or update or delete on public.stok_dizgi_ara_stok
  for each row execute function public.ewatt_dizgi_portal_feed_sync();

-- Mevcut kayıtlar için beslemeyi bir kez doldur (idempotent).
insert into public.ewatt_dizgi_portal_feed (
  id, kayit_turu, dizgi_id, public_token, takip_kodu, part_id,
  part_ad, part_kod, adet, durum, firma_sorumlu, created_at, updated_at
)
select
  'paket:' || d.id::text, 'paket', d.id, d.public_token, d.takip_kodu, d.part_id,
  coalesce(p.ad, 'Parça'), p.kod, d.adet, d.durum, d.firma_sorumlu, d.created_at, now()
  from public.stok_kart_dizgi d
  left join public.stok_parts p on p.id = d.part_id
on conflict (id) do update set
  durum = excluded.durum, adet = excluded.adet, updated_at = now();

-- Realtime: portal beslemesindeki değişiklikler anon abonelere iletilir.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ewatt_dizgi_portal_feed'
  ) then
    alter publication supabase_realtime add table public.ewatt_dizgi_portal_feed;
  end if;
end
$$;

-- ---------------------------------------------------------------- 4) SMD TAMAMLAMA (İKİ SEÇENEK)

create or replace function public.stok_dizgi_smd_tamamla(
  p_token text,
  p_secenek text,
  p_not text default null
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
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  -- Dış link (anon), stok admini veya onaylı dizgi atölyesi ilerletebilir.
  -- QC onayı ve ara stoktan çekme yalnızca admin'de kalır.
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_dizgi_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if v_secenek not in ('direkt', 'ara_stok') then
    raise exception 'Geçersiz SMD tamamlama seçeneği.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki geçersiz.';
  end if;

  if v_kayit.durum <> 'smd_diziliyor' then
    raise exception 'Bu iş paketi SMD tamamlama için uygun durumda değil.';
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  if v_secenek = 'direkt' then
    v_durum := 'dip_devredildi';
    v_aciklama := coalesce(v_not, 'SMD tamamlandı; tüm adet doğrudan DIP dizgiye devredildi.');
  else
    v_durum := 'smd_ara_stokta';
    v_aciklama := coalesce(v_not, 'SMD tamamlandı; adet DIP ara stoğa alındı.');

    insert into public.stok_dizgi_ara_stok (
      part_id, adet, son_takip_kodu, son_dizgi_id, aciklama, olusturan, created_at, updated_at
    ) values (
      v_kayit.part_id, v_kayit.adet, v_kayit.takip_kodu, v_kayit.id,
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
      v_kayit.part_id, v_kayit.adet, 'smd_tamamlandi', v_kayit.takip_kodu, v_kayit.id, v_yapan
    );
  end if;

  update public.stok_kart_dizgi
     set durum = v_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', v_durum,
             'not', v_aciklama,
             'yapan', v_yapan
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

-- ---------------------------------------------------------------- 5) KISMİ ADETLE DIP BAŞLATMA (ADMIN)

create or replace function public.stok_dizgi_ara_stok_cek(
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
  v_bakiye public.stok_dizgi_ara_stok%rowtype;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_yapan text := coalesce(nullif(btrim(coalesce(p_firma_sorumlu, '')), ''), 'DIP Dizgi');
  v_adet integer := coalesce(p_adet, 0);
  v_kalan integer;
  v_ad text;
  v_kod text;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if v_adet <= 0 then
    raise exception 'Çekilecek adet 0''dan büyük olmalıdır.';
  end if;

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
    part_id, adet, firma_sorumlu, durum, kaynak_ara_stok, aciklama, durum_gecmisi
  ) values (
    p_part_id, v_adet, v_yapan, 'dip_devredildi', true, v_not,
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
    'durum', 'dip_devredildi'
  );
end;
$$;

-- ---------------------------------------------------------------- 6) YETKİLER

revoke all on public.stok_dizgi_ara_stok from public, anon;
revoke all on public.stok_dizgi_ara_stok_hareketler from public, anon;
grant select, insert, update, delete on public.stok_dizgi_ara_stok to authenticated, service_role;
grant select, insert on public.stok_dizgi_ara_stok_hareketler to authenticated, service_role;

alter table public.stok_dizgi_ara_stok enable row level security;
alter table public.stok_dizgi_ara_stok_hareketler enable row level security;

drop policy if exists ewatt_v20_ara_stok_read on public.stok_dizgi_ara_stok;
create policy ewatt_v20_ara_stok_read
  on public.stok_dizgi_ara_stok for select to authenticated
  using (public.ewatt_is_approved_user());
drop policy if exists ewatt_v20_ara_stok_write on public.stok_dizgi_ara_stok;
create policy ewatt_v20_ara_stok_write
  on public.stok_dizgi_ara_stok for all to authenticated
  using (public.ewatt_is_stok_admin_user())
  with check (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_v20_ara_stok_hareket_read on public.stok_dizgi_ara_stok_hareketler;
create policy ewatt_v20_ara_stok_hareket_read
  on public.stok_dizgi_ara_stok_hareketler for select to authenticated
  using (public.ewatt_is_approved_user());
drop policy if exists ewatt_v20_ara_stok_hareket_write on public.stok_dizgi_ara_stok_hareketler;
create policy ewatt_v20_ara_stok_hareket_write
  on public.stok_dizgi_ara_stok_hareketler for insert to authenticated
  with check (public.ewatt_is_stok_admin_user());

revoke all on public.ewatt_dizgi_portal_feed from public;
grant select on public.ewatt_dizgi_portal_feed to anon, authenticated, service_role;

revoke all on function public.ewatt_dizgi_portal_feed_sync() from public;
grant execute on function public.ewatt_dizgi_portal_feed_sync() to service_role;

revoke all on function public.stok_dizgi_smd_tamamla(text, text, text) from public;
grant execute on function public.stok_dizgi_smd_tamamla(text, text, text)
  to anon, authenticated, service_role;

revoke all on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text) from public;
grant execute on function public.stok_dizgi_ara_stok_cek(uuid, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
