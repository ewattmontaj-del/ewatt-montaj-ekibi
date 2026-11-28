-- supabase/stok_schema.sql
-- Stok ve üretim takip modülü. Mevcut EWatt tabloları değiştirilmez.

create table if not exists stok_parts (
  id uuid primary key default gen_random_uuid(),
  ad text not null unique,
  -- DB değerleri korunur: kutu, kablo, devre, ekran, led, rfid, koli, etiket, aksesuar, diger
  -- Ekran adları: Kasa, Kablo, PCB, Ekran, LED, RFID, Koli, Etiket, Aksesuar (bağımsız satış), Diğer
  tur text not null,
  birim text not null default 'adet',
  stok integer not null default 0,
  kritik_esik integer not null default 0,
  renge_bagli boolean not null default false,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists stok_models (
  id uuid primary key default gen_random_uuid(),
  kisa_ad text not null unique,
  tam_ad text,
  kategori text not null,        -- wallbox, portatif
  hazir_stok integer not null default 0,
  hedef_stok integer not null default 0,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists stok_bom (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references stok_models(id) on delete cascade,
  part_id uuid not null references stok_parts(id) on delete restrict,
  miktar integer not null default 1,
  unique (model_id, part_id)

);

create table if not exists stok_koli_tipleri (
  id uuid primary key default gen_random_uuid(),
  ad text not null unique,
  part_id uuid not null references stok_parts(id) on delete restrict
);

create table if not exists stok_seri_sayac (
  model_kodu text not null,
  yymm text not null,
  son_sira integer not null default 0,
  primary key (model_kodu, yymm)
);

create table if not exists stok_cihazlar (
  id uuid primary key default gen_random_uuid(),
  seri_no text not null unique,
  model_id uuid not null references stok_models(id),
  renk text,
  durum text not null default 'hazir_stok',
  musteri_adi text,
  uretim_tarihi timestamptz not null default now(),
  olusturan text
);

create table if not exists stok_islemler (
  id uuid primary key default gen_random_uuid(),
  model_id uuid references stok_models(id),
  hedef text not null,            -- musteriye, hazir_stok
  musteri_adi text,
  not_metni text,

  olusturan text,
  created_at timestamptz not null default now()
);

create table if not exists stok_islem_kalemleri (
  id uuid primary key default gen_random_uuid(),
  islem_id uuid not null references stok_islemler(id) on delete cascade,
  part_id uuid not null references stok_parts(id),
  miktar integer not null,
  renk text
);

create table if not exists stok_hareketler (
  id uuid primary key default gen_random_uuid(),
  part_id uuid references stok_parts(id),
  model_id uuid references stok_models(id),
  miktar integer not null,        -- + giriş, - çıkış
  neden text not null,            -- uretim, satis, koli, sayim, giris
  islem_id uuid references stok_islemler(id),
  olusturan text,
  created_at timestamptz not null default now()
);

-- EWatt seri standardı: EWA-000123 (10 karakter, global 6 haneli sıra).
-- p_model_kodu imzası geriye dönük uyumluluk için korunur; sıra artık modele
-- değil tüm cihazlara göre üretilir. Eski EWA-PT-... serileri sorgularda
-- değiştirilmez; yeni üretimler mevcut EWA-###### kayıtlarının üzerinden devam eder.
create or replace function stok_next_serial(p_model_kodu text)
returns text language plpgsql as $$
declare
  v_sayac_kodu text := '__ewatt_global__';
  v_donem text := 'GLOBAL';
  v_sira integer;
begin
  insert into stok_seri_sayac (model_kodu, yymm, son_sira)
  select
    v_sayac_kodu,
    v_donem,
    coalesce((
      select max(substring(seri_no from '^EWA-([0-9]{6})$')::integer)
      from stok_cihazlar
      where seri_no ~ '^EWA-[0-9]{6}$'
    ), 0) + 1
  on conflict (model_kodu, yymm)
  do update set son_sira = greatest(stok_seri_sayac.son_sira, excluded.son_sira) + 1
  returning son_sira into v_sira;

  return 'EWA-' || lpad(v_sira::text, 6, '0');
end;
$$;

-- EWatt fiş standardı: FIS-000058 (FIS- + 6 haneli global sıra).
-- Eski FIS-YYYY-###### kayıtları okunur ve aranır; içerikleri değiştirilmez.
-- Kolon adları geriye dönük uyumluluk için korunur (v4/v5/v7/v10 ile aynı).
alter table stok_islemler add column if not exists fatura_no text;
alter table stok_cihazlar add column if not exists fatura_no text;

create sequence if not exists stok_fis_seq start 1;

create or replace function stok_next_fis_no() returns text
language plpgsql as $$
declare
  v_max integer := 0;
  v_sira integer;
begin
  select greatest(
    coalesce((
      select max(substring(fatura_no from '^FIS-([0-9]{6})$')::integer)
      from stok_islemler
      where fatura_no ~ '^FIS-[0-9]{6}$'
    ), 0),
    coalesce((
      select max(substring(fatura_no from '^FIS-[0-9]{4}-([0-9]{6})$')::integer)
      from stok_islemler
      where fatura_no ~ '^FIS-[0-9]{4}-[0-9]{6}$'
    ), 0),
    coalesce((
      select max(substring(fatura_no from '^FIS-([0-9]{6})$')::integer)
      from stok_cihazlar
      where fatura_no ~ '^FIS-[0-9]{6}$'
    ), 0),
    coalesce((
      select max(substring(fatura_no from '^FIS-[0-9]{4}-([0-9]{6})$')::integer)
      from stok_cihazlar
      where fatura_no ~ '^FIS-[0-9]{4}-[0-9]{6}$'
    ), 0)
  ) into v_max;

  if v_max > 0 then
    perform setval(
      'stok_fis_seq',
      greatest(v_max, (select last_value from stok_fis_seq)),
      true
    );
  end if;

  v_sira := nextval('stok_fis_seq');
  return 'FIS-' || lpad(v_sira::text, 6, '0');
end;
$$;

-- ============================================================================
-- EK: ATOMİK STOK / ÜRETİM FONKSİYONLARI
-- ----------------------------------------------------------------------------
-- Stok kuralı: stok_parts.stok alanına uygulamadan ASLA doğrudan yazılmaz.
-- Tüm değişiklikler aşağıdaki fonksiyonlar üzerinden, stok_hareketler kaydıyla
-- birlikte ve tek transaction içinde yapılır. Hata olursa tamamı geri alınır.
-- ============================================================================

-- Üretim / müşteriye çıkış kaydı:
--   * stok_islemler + stok_islem_kalemleri
--   * her kalem için negatif stok_hareketler (neden: uretim | satis)
--   * stok_parts.stok düşümü
--   * hedef 'hazir_stok' ise: seri no üretimi + stok_cihazlar + stok_models.hazir_stok
create or replace function stok_uretim_kaydet(
  p_model_id uuid,
  p_hedef text,
  p_musteri_adi text default null,
  p_not_metni text default null,
  p_renk text default null,
  p_kalemler jsonb default '[]'::jsonb,
  p_olusturan text default null
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_model stok_models%rowtype;
  v_seri text;
  v_cihaz_id uuid;
  v_kalem record;
  v_neden text;
  v_adet integer := 0;
begin
  if p_hedef not in ('musteriye', 'hazir_stok') then
    raise exception 'Geçersiz hedef: %', p_hedef;
  end if;

  if p_hedef = 'musteriye' and coalesce(trim(p_musteri_adi), '') = '' then
    raise exception 'Müşteri adı zorunludur.';
  end if;

  if p_kalemler is not null and jsonb_typeof(p_kalemler) <> 'array' then
    raise exception 'Parça listesi geçersiz.';
  end if;

  select * into v_model
    from stok_models
   where id = p_model_id and aktif = true;

  if not found then
    raise exception 'Model bulunamadı veya pasif.';
  end if;

  v_neden := case when p_hedef = 'hazir_stok' then 'uretim' else 'satis' end;

  insert into stok_islemler (model_id, hedef, musteri_adi, not_metni, olusturan)
  values (
    p_model_id,
    p_hedef,
    nullif(trim(p_musteri_adi), ''),
    nullif(trim(p_not_metni), ''),
    nullif(trim(p_olusturan), '')
  )
  returning id into v_islem_id;

  for v_kalem in
    select (elem->>'part_id')::uuid as part_id,
           coalesce((elem->>'miktar')::integer, 0) as miktar
      from jsonb_array_elements(coalesce(p_kalemler, '[]'::jsonb)) as elem
  loop
    if v_kalem.part_id is null then
      raise exception 'Parça seçimi geçersiz.';
    end if;

    if v_kalem.miktar <= 0 then
      raise exception 'Parça miktarı 0''dan büyük olmalıdır.';
    end if;

    insert into stok_islem_kalemleri (islem_id, part_id, miktar, renk)
    values (v_islem_id, v_kalem.part_id, v_kalem.miktar, nullif(trim(p_renk), ''));

    insert into stok_hareketler (part_id, model_id, miktar, neden, islem_id, olusturan)
    values (
      v_kalem.part_id,
      p_model_id,
      -v_kalem.miktar,
      v_neden,
      v_islem_id,
      nullif(trim(p_olusturan), '')
    );

    update stok_parts
       set stok = stok - v_kalem.miktar
     where id = v_kalem.part_id;

    v_adet := v_adet + 1;
  end loop;

  if p_hedef = 'hazir_stok' then
    v_seri := stok_next_serial(v_model.kisa_ad);

    insert into stok_cihazlar (seri_no, model_id, renk, durum, olusturan)
    values (
      v_seri,
      p_model_id,
      nullif(trim(p_renk), ''),
      'hazir_stok',
      nullif(trim(p_olusturan), '')
    )
    returning id into v_cihaz_id;

    update stok_models
       set hazir_stok = hazir_stok + 1
     where id = p_model_id;
  end if;

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'seri_no', v_seri,
    'cihaz_id', v_cihaz_id,
    'kalem_sayisi', v_adet
  );
end;
$$;

-- Stok girişi / sayım düzeltmesi: hareket yazar ve stok_parts.stok'u günceller.
-- Pozitif miktar giriş, negatif miktar düşüş anlamına gelir.
create or replace function stok_hareket_ekle(
  p_part_id uuid,
  p_miktar integer,
  p_neden text default 'giris',
  p_olusturan text default null
) returns integer
language plpgsql
as $$
declare
  v_yeni integer;
begin
  if p_miktar is null or p_miktar = 0 then
    raise exception 'Hareket miktarı 0 olamaz.';
  end if;

  if p_neden not in ('giris', 'sayim', 'koli', 'uretim', 'satis') then
    raise exception 'Geçersiz hareket nedeni: %', p_neden;
  end if;

  insert into stok_hareketler (part_id, miktar, neden, olusturan)
  values (p_part_id, p_miktar, p_neden, nullif(trim(p_olusturan), ''));

  update stok_parts
     set stok = stok + p_miktar
   where id = p_part_id
   returning stok into v_yeni;

  if v_yeni is null then
    raise exception 'Parça bulunamadı.';
  end if;

  return v_yeni;
end;
$$;

-- ================================================================ KART DİZGİ (v17)
-- SMD → DIP → EWatt Şarj Montaj Ekibi. Ayrıntılı notlar:
-- supabase/stok_schema_v17_kart_dizgi.sql
-- public_get kart kodunu okuduğu için v16 (stok_parts.kod) gereklidir.

alter table public.stok_parts add column if not exists kod text;

create sequence if not exists public.stok_dizgi_seq start 1;

create or replace function public.stok_next_dizgi_kodu()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer := 0;
  v_sira integer;
begin
  select coalesce(max(substring(takip_kodu from '^DZ-([0-9]{5})$')::integer), 0)
    into v_max
    from public.stok_kart_dizgi
   where takip_kodu ~ '^DZ-[0-9]{5}$';

  if v_max > 0 then
    perform setval(
      'public.stok_dizgi_seq',
      greatest(v_max, (select last_value from public.stok_dizgi_seq)),
      true
    );
  end if;

  v_sira := nextval('public.stok_dizgi_seq');
  return 'DZ-' || lpad(v_sira::text, 5, '0');
end;
$$;

create table if not exists public.stok_kart_dizgi (
  id uuid primary key default gen_random_uuid(),
  takip_kodu text not null unique default public.stok_next_dizgi_kodu(),
  public_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  part_id uuid not null references public.stok_parts(id),
  adet integer not null check (adet > 0),
  firma_sorumlu text not null default 'DIP Dizgi',
  durum text not null default 'gonderildi'
    check (durum in (
      'gonderildi', 'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi',
      'dip_diziliyor', 'ewatt_devredildi', 'stok_onaylandi'
    )),
  saglam_adet integer,
  hatali_adet integer not null default 0,
  firma_notu text,
  qc_notu text,
  qc_yapan text,
  durum_gecmisi jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists stok_kart_dizgi_durum_idx
  on public.stok_kart_dizgi (durum, created_at desc);

create or replace function public.stok_dizgi_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists stok_dizgi_touch_updated_at_trg on public.stok_kart_dizgi;
create trigger stok_dizgi_touch_updated_at_trg
  before update on public.stok_kart_dizgi
  for each row execute function public.stok_dizgi_touch_updated_at();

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
    else -1
  end;
end;
$$;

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
    'firma_sorumlu', d.firma_sorumlu,
    'durum', d.durum,
    'saglam_adet', d.saglam_adet,
    'hatali_adet', d.hatali_adet,
    'firma_notu', d.firma_notu,
    'qc_notu', d.qc_notu,
    'qc_yapan', d.qc_yapan,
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

create or replace function public.stok_dizgi_public_update(
  p_token text,
  p_durum text,
  p_not text default null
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

  -- EWatt'a devirden sonra dış link salt okunur.
  if public.stok_dizgi_asama_sirasi(v_kayit.durum) >= 5 then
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

  if v_hedef_sira = v_mevcut_sira then
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  if v_mevcut_sira >= 3 and v_hedef_sira <= 2 then
    raise exception 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  end if;

  if v_hedef_sira <> v_mevcut_sira + 1 then
    raise exception 'Aşamalar sırayla ilerletilmelidir.';
  end if;

  update public.stok_kart_dizgi
     set durum = p_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', p_durum,
             'not', v_not,
             'yapan', coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci')
           )
         ),
         completed_at = case when p_durum = 'ewatt_devredildi' then now() else v_kayit.completed_at end,
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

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
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_yapan text := nullif(btrim(coalesce(p_yapan, '')), '');
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
begin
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

  if p_saglam is null or p_saglam <= 0 then
    raise exception 'Sağlam adet 0''dan büyük olmalıdır.';
  end if;

  if p_hatali is null or p_hatali < 0 then
    raise exception 'Hatalı adet negatif olamaz.';
  end if;

  if p_saglam + p_hatali > v_kayit.adet then
    raise exception 'Sağlam + hatalı adet, emir adedini aşamaz.';
  end if;

  perform public.stok_hareket_ekle(v_kayit.part_id, p_saglam, 'giris', v_yapan);

  update public.stok_kart_dizgi
     set durum = 'stok_onaylandi',
         saglam_adet = p_saglam,
         hatali_adet = p_hatali,
         qc_notu = v_not,
         qc_yapan = v_yapan,
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', 'stok_onaylandi',
             'not', v_not,
             'yapan', v_yapan
           )
         ),
         completed_at = now(),
         updated_at = now()
   where id = v_kayit.id;

  return jsonb_build_object(
    'id', v_kayit.id,
    'durum', 'stok_onaylandi',
    'saglam_adet', p_saglam,
    'hatali_adet', p_hatali
  );
end;
$$;

revoke all on public.stok_kart_dizgi from public, anon;
grant select, insert, update, delete on public.stok_kart_dizgi to authenticated, service_role;
grant usage, select on sequence public.stok_dizgi_seq to authenticated, service_role;
grant execute on function public.stok_next_dizgi_kodu() to authenticated, service_role;
grant execute on function public.stok_dizgi_asama_sirasi(text) to anon, authenticated, service_role;
grant execute on function public.stok_dizgi_touch_updated_at() to authenticated, service_role;

revoke all on function public.stok_dizgi_public_get(text) from public;
grant execute on function public.stok_dizgi_public_get(text) to anon, authenticated, service_role;

revoke all on function public.stok_dizgi_public_update(text, text, text) from public;
grant execute on function public.stok_dizgi_public_update(text, text, text) to anon, authenticated, service_role;

revoke all on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text) from public;
grant execute on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
