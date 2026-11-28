-- supabase/stok_schema_v17_kart_dizgi.sql
-- EWatt Stok & Üretim: Kart Dizgi süreç takibi
--   SMD Bölümü → DIP Bölümü → EWatt Şarj Montaj Ekibi (Kalite Kontrol)
--
--   * Her iş emri TEK bir public_token ile paylaşılır; dışarıdan giriş yapılmaz.
--   * Aşamalar yalnızca ileri yönde ilerler. DIP devrinden sonra smd_* adımlarına
--     dönülemez; EWatt'a devirden sonra dış link TAMAMEN salt okunur olur.
--   * QC onayı (stok_onaylandi) yalnızca iç yönetim ekranından, yetkili
--     (authenticated) oturumla yapılır; yalnızca sağlam adet stoğa girer.
--
-- Supabase SQL Editor'da bir kez çalıştırın. Mevcut kayıtlara UPDATE yapılmaz.
-- public_get kart kodunu okuduğu için v16 (stok_parts.kod) gereklidir; eksikse
-- aşağıda güvenli şekilde açılır.

alter table public.stok_parts add column if not exists kod text;

-- ---------------------------------------------------------------- 1) SIRA / TABLO

create sequence if not exists public.stok_dizgi_seq start 1;

-- Takip kodu standardı: DZ-00001. Eski kayıtlar okunur; sıra en büyük
-- mevcut numaradan devam eder, sayaç geriye sarılmaz.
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
  -- İş paketi takip kodu (iç kullanım): DZ-00001
  takip_kodu text not null unique default public.stok_next_dizgi_kodu(),
  -- Dizgi süreci firması / taşeron için üretilen TEK ortak erişim anahtarı.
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
  -- Her geçişin zaman damgası, aşama adı ve notu [{zaman, asama, not, yapan}, ...]
  durum_gecmisi jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists stok_kart_dizgi_durum_idx
  on public.stok_kart_dizgi (durum, created_at desc);

-- updated_at her değişiklikte sunucu tarafında güncellenir.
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

-- Aşama sırası: kilit kurallarının tek kaynağı.
create or replace function public.stok_dizgi_asama_sirasi(p_durum text)
returns integer
language plpgsql
immutable
set search_path = public
as $$
begin
  return case p_durum
    when 'gonderildi'       then 0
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

-- ---------------------------------------------------------------- 2) PUBLIC OKUMA

-- Login gerektirmez. yalnızca p_token bilen taraf iş emrini okuyabilir.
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

-- ---------------------------------------------------------------- 3) PUBLIC YAZMA (AŞAMA KİLİTLİ)

-- Dış linkten yalnızca bir sonraki aşamaya geçiş yapılabilir.
-- Kurallar istemciye.delegate edilmez; hepsi burada uygulanır.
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

  -- KURAL 3: EWatt'a devredildikten (veya QC onaylandıktan) sonra dış link
  -- hiçbir durum değişikliği yapamaz; sayfa salt okunur moda geçer.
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

  -- Aynı durum tekrar gönderilirse kayıt değişmeden döner (çift tık güvenli).
  if v_hedef_sira = v_mevcut_sira then
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  -- KURAL 1 & 2: yalnızca sıradaki adım; DIP devrinden sonra smd_* yasağı.
  if v_mevcut_sira >= 3 and v_hedef_sira <= 2 then
    raise exception 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  end if;

  if v_hedef_sira <> v_mevcut_sira + 1 then
    raise exception 'Aşamalar sırayla ilerletilmelidir. Beklenen adım: %',
      case v_mevcut_sira + 1
        when 1 then 'Kartlar Teslim Alındı'
        when 2 then 'SMD Diziliyor'
        when 3 then 'SMD Bitti — DIP Dizgiye Devret'
        when 4 then 'DIP Diziliyor'
        when 5 then 'DIP Bitti — EWatt Şarj Montaj Ekibine Devret'
        else 'bilinmiyor'
      end;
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

-- ---------------------------------------------------------------- 4) İÇ QC ONAYI

-- Yalnızca authenticated (iç yönetim) oturumu çağırabilir. Tek transaction'da
-- QC bilgilerini yazar ve SAĞLAM adet kadar stok girişi hareketi oluşturur.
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

  -- Stok yalnızca hareket fonksiyonu üzerinden değişir: sağlam adet kadar giriş.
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

-- ---------------------------------------------------------------- 5) YETKİLER

-- Dış link Doğrudan tabloya erişemez; yalnızca iki public RPC üzerinden işlem yapar.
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

-- QC onayı dış linkten asla çağrılamaz.
revoke all on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text) from public;
grant execute on function public.stok_dizgi_qc_onayla(uuid, integer, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
