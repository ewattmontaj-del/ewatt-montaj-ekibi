-- supabase/stok_schema_v24_kart_uretim_asama1.sql
-- EWATT Kart Üretim Akışı — Aşama 1 / Veri Tabanı
--
-- SMD partisi → DIP ara stok → montaj kart talebi → KK → hazır kart stoğu.
-- Bu dosya yalnızca şemayı, sıra üreticilerini, atomik RPC'leri ve RLS
-- politikalarını kurar; mevcut kart_dizgi kayıtlarına dokunmaz.
--
-- Ön koşul: v19 (stok admin kapısı), v20 (dizgi rolü), v23 (KK kabul/red)
-- uygulanmış olmalı. Supabase SQL Editor'da bir kez çalıştırın.

-- ---------------------------------------------------------------- 0) YETKİ YARDIMCILARI

-- Onaylı montaj hesabı. Demote edilen badral hesabı stok yazmalarında
-- montaj sayılmaz (v19 kararı korunur).
create or replace function public.ewatt_v24_is_montaj_user()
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
       and lower(btrim(coalesce(p.email, ''))) <> 'badralbadralmahmoud2003@gmail.com'
       and lower(btrim(coalesce(p.role, ''))) in ('montaj', 'montaj ekibi')
  );
end;
$$;

-- Admin veya onaylı dizgi atölyesi: SMD/DIP ara stok ve parti yazmaları.
create or replace function public.ewatt_v24_can_write_kart_uretim()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.ewatt_is_stok_admin_user() then
    return true;
  end if;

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
       and lower(btrim(coalesce(p.email, ''))) <> 'badralbadralmahmoud2003@gmail.com'
       and lower(btrim(coalesce(p.role, ''))) in ('dizgi', 'dizgi atölyesi')
  );
end;
$$;

-- Montaj talebi oluşturma: admin veya onaylı montaj hesabı.
create or replace function public.ewatt_v24_can_create_montaj_talebi()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return public.ewatt_is_stok_admin_user() or public.ewatt_v24_is_montaj_user();
end;
$$;

revoke all on function public.ewatt_v24_is_montaj_user() from public, anon;
revoke all on function public.ewatt_v24_can_write_kart_uretim() from public, anon;
revoke all on function public.ewatt_v24_can_create_montaj_talebi() from public, anon;
grant execute on function public.ewatt_v24_is_montaj_user() to authenticated, service_role;
grant execute on function public.ewatt_v24_can_write_kart_uretim() to authenticated, service_role;
grant execute on function public.ewatt_v24_can_create_montaj_talebi() to authenticated, service_role;

-- ---------------------------------------------------------------- 1) SIRA ÜRETİCİLERİ

create sequence if not exists public.kart_uretim_parti_seq start 1;
create sequence if not exists public.kart_montaj_talep_seq start 1;

-- PRT-00001 biçimi. Mevcut en büyük numaradan devam eder; sayaç geri sarmaz.
create or replace function public.stok_next_uretim_parti_no()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer := 0;
  v_sira integer;
begin
  select coalesce(max(substring(parti_no from '^PRT-([0-9]{5})$')::integer), 0)
    into v_max
    from public.uretim_partisi
   where parti_no ~ '^PRT-[0-9]{5}$';

  if v_max > 0 then
    perform setval(
      'public.kart_uretim_parti_seq',
      greatest(v_max, (select last_value from public.kart_uretim_parti_seq)),
      true
    );
  end if;

  v_sira := nextval('public.kart_uretim_parti_seq');
  return 'PRT-' || lpad(v_sira::text, 5, '0');
end;
$$;

-- TLP-00001 biçimi.
create or replace function public.stok_next_montaj_talep_no()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer := 0;
  v_sira integer;
begin
  select coalesce(max(substring(talep_no from '^TLP-([0-9]{5})$')::integer), 0)
    into v_max
    from public.montaj_kart_talebi
   where talep_no ~ '^TLP-[0-9]{5}$';

  if v_max > 0 then
    perform setval(
      'public.kart_montaj_talep_seq',
      greatest(v_max, (select last_value from public.kart_montaj_talep_seq)),
      true
    );
  end if;

  v_sira := nextval('public.kart_montaj_talep_seq');
  return 'TLP-' || lpad(v_sira::text, 5, '0');
end;
$$;

revoke all on sequence public.kart_uretim_parti_seq from public, anon;
revoke all on sequence public.kart_montaj_talep_seq from public, anon;
grant usage, select on sequence public.kart_uretim_parti_seq to authenticated, service_role;
grant usage, select on sequence public.kart_montaj_talep_seq to authenticated, service_role;

revoke all on function public.stok_next_uretim_parti_no() from public, anon;
revoke all on function public.stok_next_montaj_talep_no() from public, anon;
grant execute on function public.stok_next_uretim_parti_no() to authenticated, service_role;
grant execute on function public.stok_next_montaj_talep_no() to authenticated, service_role;

-- ---------------------------------------------------------------- 2) TABLOLAR

create table if not exists public.kart_modelleri (
  id uuid primary key default gen_random_uuid(),
  pcb_kodu text not null unique,
  model_adi text not null,
  ekran_bilgisi text,
  rfid_bilgisi text,
  led_bilgisi text,
  notlar text,
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- SMD bitince otomatik, DIP atölyesi eldeki sayıyı girince manuel güncellenir.
-- aciklama, stok_dip_ara_stok_guncelle(p_aciklama) parametresini saklar.
create table if not exists public.kart_ara_stok (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null unique references public.kart_modelleri(id) on delete cascade,
  adet integer not null default 0 check (adet >= 0),
  aciklama text,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.kart_ara_stok add column if not exists aciklama text;

-- model_listesi biçimi: [{"model_id":"<uuid>","adet":100}, ...]
create table if not exists public.uretim_partisi (
  id uuid primary key default gen_random_uuid(),
  parti_no text not null unique default public.stok_next_uretim_parti_no(),
  model_listesi jsonb not null default '[]'::jsonb,
  toplam_adet integer not null default 0 check (toplam_adet >= 0),
  asama text not null default 'smd' check (asama in ('smd', 'dip', 'kk', 'tamamlandi')),
  kaynak text not null default 'smd_talep' check (kaynak in ('smd_talep', 'dip_ara_stok')),
  notlar text,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.montaj_kart_talebi (
  id uuid primary key default gen_random_uuid(),
  talep_no text not null unique default public.stok_next_montaj_talep_no(),
  model_id uuid not null references public.kart_modelleri(id) on delete restrict,
  istenen_adet integer not null check (istenen_adet > 0),
  karsilanan_adet integer not null default 0 check (karsilanan_adet >= 0),
  durum text not null default 'beklemede' check (durum in ('beklemede', 'dip_uretimde', 'smd_bekliyor', 'kk_bekliyor', 'tamamlandi', 'iptal')),
  parti_id uuid references public.uretim_partisi(id) on delete set null,
  notlar text,
  talep_eden uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- KK'den geçmiş sağlam kart stoğu (cihaz değil, kart).
create table if not exists public.hazir_kart_stok (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null unique references public.kart_modelleri(id) on delete cascade,
  adet integer not null default 0 check (adet >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.kk_kayit (
  id uuid primary key default gen_random_uuid(),
  parti_id uuid not null references public.uretim_partisi(id) on delete cascade,
  model_id uuid not null references public.kart_modelleri(id) on delete restrict,
  kabul_adet integer not null default 0 check (kabul_adet >= 0),
  red_adet integer not null default 0 check (red_adet >= 0),
  red_notu text,
  onaylayan_id uuid references auth.users(id),
  tarih timestamptz not null default now()
);

comment on table public.kart_ara_stok is
  'SMD tamamlanınca veya DIP atölyesi sayımıyla güncellenen model bazlı ara kart stoğu.';
comment on table public.uretim_partisi is
  'SMD/DIP/KK aşamalarını taşıyan üretim partisi; model_listesi JSONB dizisidir.';
comment on table public.hazir_kart_stok is
  'KK sonrası ana stoğa alınan sağlam kart adedi.';
comment on table public.kk_kayit is
  'Parti ve model bazlı KK kabul/red kaydı.';

-- updated_at doğrudan yazımda da güncellensin (RPC'ler zaten now() yazar).
create or replace function public.ewatt_v24_touch_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ewatt_v24_kart_modelleri_touch on public.kart_modelleri;
create trigger ewatt_v24_kart_modelleri_touch
  before update on public.kart_modelleri
  for each row execute function public.ewatt_v24_touch_updated_at();

drop trigger if exists ewatt_v24_kart_ara_stok_touch on public.kart_ara_stok;
create trigger ewatt_v24_kart_ara_stok_touch
  before update on public.kart_ara_stok
  for each row execute function public.ewatt_v24_touch_updated_at();

drop trigger if exists ewatt_v24_uretim_partisi_touch on public.uretim_partisi;
create trigger ewatt_v24_uretim_partisi_touch
  before update on public.uretim_partisi
  for each row execute function public.ewatt_v24_touch_updated_at();

drop trigger if exists ewatt_v24_montaj_kart_talebi_touch on public.montaj_kart_talebi;
create trigger ewatt_v24_montaj_kart_talebi_touch
  before update on public.montaj_kart_talebi
  for each row execute function public.ewatt_v24_touch_updated_at();

drop trigger if exists ewatt_v24_hazir_kart_stok_touch on public.hazir_kart_stok;
create trigger ewatt_v24_hazir_kart_stok_touch
  before update on public.hazir_kart_stok
  for each row execute function public.ewatt_v24_touch_updated_at();

revoke all on function public.ewatt_v24_touch_updated_at() from public;
grant execute on function public.ewatt_v24_touch_updated_at() to service_role;

-- --------------------------------------------- 3) SMD TAMAMLAMA → ARA STOK

-- Yetki: admin veya onaylı dizgi. Parti yalnızca SMD aşamasında olabilir; model_listesi
-- [{"model_id":uuid,"adet":n}, ...] biçiminde ve toplam_adet ile tutarlı olmalı.
create or replace function public.stok_smd_tamamla_ara_stoga(p_parti_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parti public.uretim_partisi%rowtype;
  v_kalem jsonb;
  v_model_id uuid;
  v_adet integer;
  v_model_adi text;
  v_pcb_kodu text;
  v_toplam integer := 0;
  v_ara_adet integer;
  v_kalemler jsonb := '[]'::jsonb;
begin
  if not public.ewatt_v24_can_write_kart_uretim() then
    raise exception 'Bu işlem için yalnızca admin veya onaylı dizgi yetkisi gereklidir.';
  end if;

  select * into v_parti
    from public.uretim_partisi
   where id = p_parti_id
   for update;

  if not found then
    raise exception 'Üretim partisi bulunamadı.';
  end if;

  if v_parti.asama <> 'smd' then
    raise exception 'Bu parti SMD aşamasında değil.';
  end if;

  if jsonb_typeof(v_parti.model_listesi) <> 'array' then
    raise exception 'Parti model_listesi JSON dizisi olmalıdır.';
  end if;
  if jsonb_array_length(v_parti.model_listesi) = 0 then
    raise exception 'Parti model_listesi boş olamaz.';
  end if;

  for v_kalem in
    select value
      from jsonb_array_elements(v_parti.model_listesi)
  loop
    v_model_id := nullif(btrim(v_kalem->>'model_id'), '')::uuid;
    v_adet := nullif(btrim(v_kalem->>'adet'), '')::integer;

    if v_model_id is null or v_adet is null or v_adet <= 0 then
      raise exception 'Parti model_listesi geçersiz: model_id ve pozitif adet zorunludur.';
    end if;

    select model_adi, pcb_kodu
      into v_model_adi, v_pcb_kodu
      from public.kart_modelleri
     where id = v_model_id;

    if not found then
      raise exception 'Kart modeli bulunamadı: %', v_model_id;
    end if;

    v_toplam := v_toplam + v_adet;

    insert into public.kart_ara_stok (model_id, adet, updated_by)
    values (v_model_id, v_adet, auth.uid())
    on conflict (model_id) do update set
      adet = public.kart_ara_stok.adet + excluded.adet,
      updated_by = excluded.updated_by,
      updated_at = now()
    returning adet into v_ara_adet;

    v_kalemler := v_kalemler || jsonb_build_array(jsonb_build_object(
      'model_id', v_model_id,
      'model_adi', v_model_adi,
      'pcb_kodu', v_pcb_kodu,
      'adet', v_adet,
      'ara_stok', v_ara_adet
    ));
  end loop;

  if v_toplam <> v_parti.toplam_adet then
    raise exception 'Parti model toplamı (%s), parti adedine (%s) eşit olmalıdır.',
      v_toplam, v_parti.toplam_adet;
  end if;

  update public.uretim_partisi
     set asama = 'dip',
         updated_at = now()
   where id = v_parti.id;

  return jsonb_build_object(
    'parti_id', v_parti.id,
    'parti_no', v_parti.parti_no,
    'asama', 'dip',
    'toplam_adet', v_toplam,
    'kalemler', v_kalemler
  );
end;
$$;

-- ------------------------------------- 4) DIP ELDEKİ ARA STOK GÜNCELLEME

-- Yetki: admin veya onaylı dizgi. Adet mutlak değer olarak yazılır (artış değil).
create or replace function public.stok_dip_ara_stok_guncelle(
  p_model_id uuid,
  p_yeni_adet integer,
  p_aciklama text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_model public.kart_modelleri%rowtype;
  v_aciklama text := nullif(btrim(coalesce(p_aciklama, '')), '');
  v_adet integer;
  v_guncellenen timestamptz;
begin
  if not public.ewatt_v24_can_write_kart_uretim() then
    raise exception 'Bu işlem için yalnızca admin veya onaylı dizgi yetkisi gereklidir.';
  end if;

  if p_yeni_adet is null or p_yeni_adet < 0 then
    raise exception 'Yeni ara stok adedi 0''dan küçük olamaz.';
  end if;

  select * into v_model
    from public.kart_modelleri
   where id = p_model_id;

  if not found then
    raise exception 'Kart modeli bulunamadı.';
  end if;

  insert into public.kart_ara_stok (model_id, adet, aciklama, updated_by)
  values (p_model_id, p_yeni_adet, v_aciklama, auth.uid())
  on conflict (model_id) do update set
    adet = excluded.adet,
    aciklama = coalesce(excluded.aciklama, public.kart_ara_stok.aciklama),
    updated_by = excluded.updated_by,
    updated_at = now()
  returning adet, updated_at into v_adet, v_guncellenen;

  return jsonb_build_object(
    'model_id', v_model.id,
    'model_adi', v_model.model_adi,
    'pcb_kodu', v_model.pcb_kodu,
    'adet', v_adet,
    'aciklama', v_aciklama,
    'updated_by', auth.uid(),
    'updated_at', v_guncellenen
  );
end;
$$;

-- ------------------------------------------------- 5) KK ONAYI (SADECE ADMIN)

-- p_kalemler biçimi:
-- [{"model_id":uuid,"kabul_adet":48,"red_adet":2,"red_notu":"Leke"}, ...]
-- Her model için kabul + red = parti model adedi olmalı; red varsa not zorunlu.
create or replace function public.stok_kk_onayla(
  p_parti_id uuid,
  p_kalemler jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parti public.uretim_partisi%rowtype;
  v_kalem jsonb;
  v_model_id uuid;
  v_kabul integer;
  v_red integer;
  v_red_not text;
  v_beklene integer;
  v_model_adi text;
  v_kk_id uuid;
  v_kk_tarih timestamptz;
  v_hazir_adet integer;
  v_hazir_guncellenen timestamptz;
  v_onaylayan uuid := auth.uid();
  v_seen uuid[] := '{}'::uuid[];
  v_kk_kayitlar jsonb := '[]'::jsonb;
  v_hazir_stoklar jsonb := '[]'::jsonb;
  v_toplam_kabul integer := 0;
  v_toplam_red integer := 0;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  select * into v_parti
    from public.uretim_partisi
   where id = p_parti_id
   for update;

  if not found then
    raise exception 'Üretim partisi bulunamadı.';
  end if;

  if v_parti.asama <> 'kk' then
    raise exception 'Bu parti kalite kontrol aşamasında değil.';
  end if;

  if jsonb_typeof(p_kalemler) <> 'array' then
    raise exception 'KK kalemleri JSON dizisi olmalıdır.';
  end if;
  if jsonb_array_length(p_kalemler) = 0 then
    raise exception 'KK kalemleri boş olamaz.';
  end if;

  for v_kalem in
    select value
      from jsonb_array_elements(p_kalemler)
  loop
    v_model_id := nullif(btrim(v_kalem->>'model_id'), '')::uuid;
    v_kabul := nullif(btrim(v_kalem->>'kabul_adet'), '')::integer;
    v_red := nullif(btrim(v_kalem->>'red_adet'), '')::integer;
    v_red_not := nullif(btrim(coalesce(v_kalem->>'red_notu', '')), '');

    if v_model_id is null or v_kabul is null or v_red is null then
      raise exception 'KK kalemi geçersiz: model_id, kabul_adet ve red_adet zorunludur.';
    end if;
    if v_kabul < 0 or v_red < 0 or (v_kabul + v_red) = 0 then
      raise exception 'KK kaleminde kabul/red adedi 0''dan büyük olmalıdır.';
    end if;
    if v_model_id = any(v_seen) then
      raise exception 'Aynı model KK kalemlerinde birden fazla kez kullanılamaz.';
    end if;

    select coalesce(sum(nullif(btrim(kalem->>'adet'), '')::integer), 0)
      into v_beklene
      from jsonb_array_elements(v_parti.model_listesi) as kalem
     where kalem->>'model_id' = v_model_id::text;

    if v_beklene = 0 then
      raise exception 'Model bu üretim partisinde yer almıyor: %', v_model_id;
    end if;
    if v_kabul + v_red <> v_beklene then
      raise exception 'Model için kabul + red (%s), parti adedine (%s) eşit olmalıdır.',
        v_kabul + v_red, v_beklene;
    end if;
    if v_red > 0 and v_red_not is null then
      raise exception 'Red adedi varsa red_notu zorunludur.';
    end if;

    select model_adi into v_model_adi
      from public.kart_modelleri
     where id = v_model_id;

    if not found then
      raise exception 'Kart modeli bulunamadı: %', v_model_id;
    end if;

    insert into public.kk_kayit (
      parti_id, model_id, kabul_adet, red_adet, red_notu, onaylayan_id
    ) values (
      v_parti.id, v_model_id, v_kabul, v_red, v_red_not, v_onaylayan
    )
    returning id, tarih into v_kk_id, v_kk_tarih;

    if v_kabul > 0 then
      insert into public.hazir_kart_stok (model_id, adet)
      values (v_model_id, v_kabul)
      on conflict (model_id) do update set
        adet = public.hazir_kart_stok.adet + excluded.adet,
        updated_at = now()
      returning adet, updated_at into v_hazir_adet, v_hazir_guncellenen;
    else
      select adet, updated_at
        into v_hazir_adet, v_hazir_guncellenen
        from public.hazir_kart_stok
       where model_id = v_model_id;
      if not found then
        v_hazir_adet := 0;
        v_hazir_guncellenen := null;
      end if;
    end if;

    v_kk_kayitlar := v_kk_kayitlar || jsonb_build_array(jsonb_build_object(
      'id', v_kk_id,
      'parti_id', v_parti.id,
      'model_id', v_model_id,
      'kabul_adet', v_kabul,
      'red_adet', v_red,
      'red_notu', v_red_not,
      'onaylayan_id', v_onaylayan,
      'tarih', v_kk_tarih
    ));

    v_hazir_stoklar := v_hazir_stoklar || jsonb_build_array(jsonb_build_object(
      'model_id', v_model_id,
      'model_adi', v_model_adi,
      'adet', v_hazir_adet,
      'updated_at', v_hazir_guncellenen
    ));

    v_seen := array_append(v_seen, v_model_id);
    v_toplam_kabul := v_toplam_kabul + v_kabul;
    v_toplam_red := v_toplam_red + v_red;
  end loop;

  if v_toplam_kabul + v_toplam_red <> v_parti.toplam_adet then
    raise exception 'KK kalemleri toplamı (%s), parti adedine (%s) eşit olmalıdır.',
      v_toplam_kabul + v_toplam_red, v_parti.toplam_adet;
  end if;

  update public.uretim_partisi
     set asama = 'tamamlandi',
         updated_at = now()
   where id = v_parti.id;

  return jsonb_build_object(
    'parti_id', v_parti.id,
    'parti_no', v_parti.parti_no,
    'asama', 'tamamlandi',
    'toplam_adet', v_parti.toplam_adet,
    'kabul_toplam', v_toplam_kabul,
    'red_toplam', v_toplam_red,
    'onaylayan_id', v_onaylayan,
    'kayitlar', v_kk_kayitlar,
    'hazir_stok', v_hazir_stoklar
  );
end;
$$;

revoke all on function public.stok_smd_tamamla_ara_stoga(uuid) from public, anon;
revoke all on function public.stok_dip_ara_stok_guncelle(uuid, integer, text) from public, anon;
revoke all on function public.stok_kk_onayla(uuid, jsonb) from public, anon;
grant execute on function public.stok_smd_tamamla_ara_stoga(uuid) to authenticated, service_role;
grant execute on function public.stok_dip_ara_stok_guncelle(uuid, integer, text) to authenticated, service_role;
grant execute on function public.stok_kk_onayla(uuid, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------- 6) RLS

revoke all on public.kart_modelleri from public, anon;
revoke all on public.kart_ara_stok from public, anon;
revoke all on public.uretim_partisi from public, anon;
revoke all on public.montaj_kart_talebi from public, anon;
revoke all on public.hazir_kart_stok from public, anon;
revoke all on public.kk_kayit from public, anon;

grant select, insert, update, delete on public.kart_modelleri to authenticated, service_role;
grant select, insert, update, delete on public.kart_ara_stok to authenticated, service_role;
grant select, insert, update, delete on public.uretim_partisi to authenticated, service_role;
grant select, insert, update, delete on public.montaj_kart_talebi to authenticated, service_role;
grant select, insert, update, delete on public.hazir_kart_stok to authenticated, service_role;
grant select, insert, update, delete on public.kk_kayit to authenticated, service_role;

alter table public.kart_modelleri enable row level security;
alter table public.kart_ara_stok enable row level security;
alter table public.uretim_partisi enable row level security;
alter table public.montaj_kart_talebi enable row level security;
alter table public.hazir_kart_stok enable row level security;
alter table public.kk_kayit enable row level security;

-- Okuma: tüm giriş yapmış kullanıcılar.
drop policy if exists ewatt_v24_kart_modelleri_read on public.kart_modelleri;
create policy ewatt_v24_kart_modelleri_read
  on public.kart_modelleri for select to authenticated
  using (auth.uid() is not null);

drop policy if exists ewatt_v24_kart_ara_stok_read on public.kart_ara_stok;
create policy ewatt_v24_kart_ara_stok_read
  on public.kart_ara_stok for select to authenticated
  using (auth.uid() is not null);

drop policy if exists ewatt_v24_uretim_partisi_read on public.uretim_partisi;
create policy ewatt_v24_uretim_partisi_read
  on public.uretim_partisi for select to authenticated
  using (auth.uid() is not null);

drop policy if exists ewatt_v24_montaj_kart_talebi_read on public.montaj_kart_talebi;
create policy ewatt_v24_montaj_kart_talebi_read
  on public.montaj_kart_talebi for select to authenticated
  using (auth.uid() is not null);

drop policy if exists ewatt_v24_hazir_kart_stok_read on public.hazir_kart_stok;
create policy ewatt_v24_hazir_kart_stok_read
  on public.hazir_kart_stok for select to authenticated
  using (auth.uid() is not null);

drop policy if exists ewatt_v24_kk_kayit_read on public.kk_kayit;
create policy ewatt_v24_kk_kayit_read
  on public.kk_kayit for select to authenticated
  using (auth.uid() is not null);

-- Yazma: kart_modelleri / hazir_kart_stok / kk_kayit yalnızca admin.
drop policy if exists ewatt_v24_kart_modelleri_write on public.kart_modelleri;
create policy ewatt_v24_kart_modelleri_write
  on public.kart_modelleri for all to authenticated
  using (public.ewatt_is_stok_admin_user())
  with check (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_v24_hazir_kart_stok_write on public.hazir_kart_stok;
create policy ewatt_v24_hazir_kart_stok_write
  on public.hazir_kart_stok for all to authenticated
  using (public.ewatt_is_stok_admin_user())
  with check (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_v24_kk_kayit_write on public.kk_kayit;
create policy ewatt_v24_kk_kayit_write
  on public.kk_kayit for all to authenticated
  using (public.ewatt_is_stok_admin_user())
  with check (public.ewatt_is_stok_admin_user());

-- Yazma: kart_ara_stok / uretim_partisi admin + onaylı dizgi.
drop policy if exists ewatt_v24_kart_ara_stok_write on public.kart_ara_stok;
create policy ewatt_v24_kart_ara_stok_write
  on public.kart_ara_stok for all to authenticated
  using (public.ewatt_v24_can_write_kart_uretim())
  with check (public.ewatt_v24_can_write_kart_uretim());

drop policy if exists ewatt_v24_uretim_partisi_write on public.uretim_partisi;
create policy ewatt_v24_uretim_partisi_write
  on public.uretim_partisi for all to authenticated
  using (public.ewatt_v24_can_write_kart_uretim())
  with check (
    public.ewatt_v24_can_write_kart_uretim()
    and (created_by is null or created_by = auth.uid() or public.ewatt_is_stok_admin_user())
  );

-- Talep oluşturma: admin + montaj. Güncelleme/silme: admin.
drop policy if exists ewatt_v24_montaj_kart_talebi_insert on public.montaj_kart_talebi;
create policy ewatt_v24_montaj_kart_talebi_insert
  on public.montaj_kart_talebi for insert to authenticated
  with check (
    public.ewatt_v24_can_create_montaj_talebi()
    and (
      talep_eden is null
      or talep_eden = auth.uid()
      or public.ewatt_is_stok_admin_user()
    )
  );

drop policy if exists ewatt_v24_montaj_kart_talebi_update on public.montaj_kart_talebi;
create policy ewatt_v24_montaj_kart_talebi_update
  on public.montaj_kart_talebi for update to authenticated
  using (public.ewatt_is_stok_admin_user())
  with check (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_v24_montaj_kart_talebi_delete on public.montaj_kart_talebi;
create policy ewatt_v24_montaj_kart_talebi_delete
  on public.montaj_kart_talebi for delete to authenticated
  using (public.ewatt_is_stok_admin_user());

notify pgrst, 'reload schema';
