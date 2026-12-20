-- supabase/migration_v40_iade_ve_degisim.sql
-- İade & Değişim modülü (Teknik Servis alt sekmesi).
--
-- Bu dosya canlı veritabanına agent tarafından çalıştırılmaz.
-- Supabase SQL Editor üzerinde manuel çalıştırılmalıdır.
-- Idempotent: tekrar çalıştırılabilir, mevcut kayıtları bozmaz.
--
-- Kapsam:
--   1) stok_iade_degisim tablosu (iade/değişim kayıtları)
--   2) iade_kodu otomatik sıra/trigger (IAD-00001)
--   3) RLS: admin ve montaj rolleri kayıt açabilir/güncelleyebilir
--   4) stok_iade_tamamla(...) RPC:
--      - Ücret iadesi: sağlam cihaz stoğa (+1), arızalı/hasarlı servise
--      - Değişim: eski cihazı aynı kurala göre al, yeni cihaz stoktan düş (-1)
--      - İşlem bildirimini bildirimler tablosuna yazar
--   5) Yeni iade kaydında otomatik yönetici/ekip bildirimi

begin;

-- ============================================================================
-- 1) TABLO
-- ============================================================================
create table if not exists public.stok_iade_degisim (
  id uuid primary key default gen_random_uuid(),
  iade_kodu text unique,
  satis_kanali text not null check (satis_kanali in ('internet', 'bayi', 'elden')),
  musteri_ad text not null,
  musteri_telefon text,
  model_id uuid references public.stok_models(id) on delete set null,
  model_ad text not null,
  seri_no text not null,
  fiziksel_durum text not null check (fiziksel_durum in ('saglam_sifir', 'kullanilmis_calisiyor', 'arizali', 'hasarli')),
  talep_turu text not null check (talep_turu in ('para_iadesi', 'degisim')),
  durum text not null default 'teslim_alindi' check (durum in ('teslim_alindi', 'degisim_bekliyor', 'ucret_iadesi_bekliyor', 'tamamlandi', 'reddedildi')),
  yeni_model_id uuid references public.stok_models(id) on delete set null,
  yeni_model_ad text,
  yeni_seri_no text,
  iade_tutari numeric,
  hasar_notu text,
  olusturan_ad text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.stok_iade_degisim is
  'Müşteriden gelen iade/değişim talepleri; Teknik Servis > İade & Değişim ekranı.';

create index if not exists stok_iade_degisim_durum_idx
  on public.stok_iade_degisim (durum, created_at desc);
create index if not exists stok_iade_degisim_seri_no_idx
  on public.stok_iade_degisim (seri_no);
create index if not exists stok_iade_degisim_musteri_idx
  on public.stok_iade_degisim (musteri_ad);

-- updated_at otomatik güncelleme
create or replace function public.ewatt_iade_degisim_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_stok_iade_degisim_updated_at on public.stok_iade_degisim;
create trigger trg_stok_iade_degisim_updated_at
before update on public.stok_iade_degisim
for each row execute function public.ewatt_iade_degisim_set_updated_at();

-- ============================================================================
-- 2) İADE KODU (IAD-00001)
-- ============================================================================
create sequence if not exists public.stok_iade_kodu_seq start 1;

create or replace function public.stok_next_iade_kodu()
returns text
language plpgsql
as $$
declare
  v_sira integer;
  v_kod text;
begin
  loop
    v_sira := nextval('public.stok_iade_kodu_seq');
    v_kod := 'IAD-' || lpad(v_sira::text, 5, '0');
    exit when not exists (select 1 from public.stok_iade_degisim where iade_kodu = v_kod);
  end loop;
  return v_kod;
end;
$$;

create or replace function public.ewatt_iade_degisim_set_kod()
returns trigger
language plpgsql
as $$
begin
  if new.iade_kodu is null or btrim(new.iade_kodu) = '' then
    new.iade_kodu := public.stok_next_iade_kodu();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stok_iade_degisim_kod on public.stok_iade_degisim;
create trigger trg_stok_iade_degisim_kod
before insert on public.stok_iade_degisim
for each row execute function public.ewatt_iade_degisim_set_kod();

-- ============================================================================
-- 3) RLS
-- ----------------------------------------------------------------------------
-- admin ve montaj rolleri (Türkçe/İngilizce varyantlar) kayıt açıp güncelleyebilir.
-- Okuma da onaylı kullanıcılar içindir; admin tam erişir.
-- ============================================================================
alter table public.stok_iade_degisim enable row level security;

-- Önceki aynı isimli politikaları temizle (idempotent).
drop policy if exists ewatt_v40_iade_select on public.stok_iade_degisim;
drop policy if exists ewatt_v40_iade_insert on public.stok_iade_degisim;
drop policy if exists ewatt_v40_iade_update on public.stok_iade_degisim;
drop policy if exists ewatt_v40_iade_delete on public.stok_iade_degisim;

-- Rol kontrolü: profiles tablosundan okunur; admin/montaj/yönetici varyantlarını kapsar.
create or replace function public.ewatt_iade_degisim_can_write()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = auth.uid()
       and coalesce(p.approval_status, 'pending') = 'approved'
       and lower(coalesce(p.role, '')) in (
         'admin', 'yönetici', 'yonetici', 'müdür', 'mudur',
         'montaj', 'montaj ekibi'
       )
  );
$$;

revoke all on function public.ewatt_iade_degisim_can_write() from public, anon;
grant execute on function public.ewatt_iade_degisim_can_write() to authenticated, service_role;

create policy ewatt_v40_iade_select
  on public.stok_iade_degisim
  for select
  to authenticated
  using (public.ewatt_is_approved_user());

create policy ewatt_v40_iade_insert
  on public.stok_iade_degisim
  for insert
  to authenticated
  with check (public.ewatt_iade_degisim_can_write());

create policy ewatt_v40_iade_update
  on public.stok_iade_degisim
  for update
  to authenticated
  using (public.ewatt_iade_degisim_can_write())
  with check (public.ewatt_iade_degisim_can_write());

create policy ewatt_v40_iade_delete
  on public.stok_iade_degisim
  for delete
  to authenticated
  using (public.ewatt_is_admin_user());

grant select, insert, update, delete on public.stok_iade_degisim to authenticated, service_role;

-- ============================================================================
-- 4) BİLDİRİM YARDIMCISI
-- ============================================================================
create or replace function public.ewatt_iade_bildirim_ekle(
  p_title text,
  p_body text,
  p_actor text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('public.bildirimler') is null then
    return;
  end if;
  insert into public.bildirimler (id, type, category, target, title, body, actor, created_at, read)
  values (
    gen_random_uuid()::text,
    'record',
    null,
    'all',
    coalesce(nullif(trim(p_title), ''), 'İade / Değişim'),
    coalesce(nullif(trim(p_body), ''), ''),
    nullif(trim(coalesce(p_actor, '')), ''),
    now(),
    false
  );
exception when others then
  -- Bildirim hatası ana işlemi bozmasın.
  null;
end;
$$;

revoke all on function public.ewatt_iade_bildirim_ekle(text, text, text) from public, anon;
grant execute on function public.ewatt_iade_bildirim_ekle(text, text, text) to authenticated, service_role;

-- Yeni kayıt açıldığında yönetici/ekiplere bildirim.
create or replace function public.ewatt_iade_degisim_notify_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_talep text;
  v_kanal text;
begin
  v_talep := case new.talep_turu
    when 'para_iadesi' then 'Para İadesi'
    when 'degisim' then 'Değişim'
    else new.talep_turu
  end;
  v_kanal := case new.satis_kanali
    when 'internet' then 'İnternet'
    when 'bayi' then 'Bayi'
    when 'elden' then 'Elden Satış'
    else coalesce(new.satis_kanali, '-')
  end;
  perform public.ewatt_iade_bildirim_ekle(
    'Yeni İade / Değişim Kaydı',
    coalesce(new.iade_kodu, 'IAD') || ' • ' || coalesce(new.musteri_ad, '-') || ' • ' || coalesce(new.model_ad, '-') || ' • ' || v_talep || ' (' || v_kanal || ')',
    new.olusturan_ad
  );
  return new;
end;
$$;

drop trigger if exists trg_stok_iade_degisim_notify_insert on public.stok_iade_degisim;
create trigger trg_stok_iade_degisim_notify_insert
after insert on public.stok_iade_degisim
for each row execute function public.ewatt_iade_degisim_notify_insert();

-- ============================================================================
-- 5) TAMAMLAMA RPC
-- ----------------------------------------------------------------------------
-- p_aksiyon:
--   'ucret_iadesi_tamamla'  -> para iadesi tamamlandı
--   'degisim_tamamla'       -> değişim tamamlandı (yeni cihaz verildi)
--   'reddet'                -> iade reddedildi / geri gönderildi
--
-- Kurallar:
--   - Sağlam/sıfır veya kullanılmış-çalışıyor: hazir_stok +1, stok_hareketler 'iade_giris'
--   - Arızalı/hasarlı: stoğa eklenmez; devices tablosuna Teknik Servis kaydı
--     (durum='in_repair' / Bakılıyor) açılır (tablo varsa).
--   - Değişimde yeni_model_id stoğu -1 düşer (yetersizse de işlem devam eder;
--     negatif stok korunumu için stok_hareketler kaydı yine yazılır ve stok
--     mevcut değerden düşülür). Operatöre uyarı döndürülür.
--   - İşlem idempotent korumalı: tamamlanmış/reddedilmiş kayıt tekrar işlenmez.
-- ============================================================================
create or replace function public.stok_iade_tamamla(
  p_iade_id uuid,
  p_aksiyon text,
  p_yeni_model_id uuid default null,
  p_yeni_model_ad text default null,
  p_yeni_seri_no text default null,
  p_iade_tutari numeric default null,
  p_not text default null,
  p_actor text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_iade public.stok_iade_degisim%rowtype;
  v_yeni_model public.stok_models%rowtype;
  v_actor text := nullif(trim(coalesce(p_actor, '')), '');
  v_not text := nullif(trim(coalesce(p_not, '')), '');
  v_aksiyon text := lower(trim(coalesce(p_aksiyon, '')));
  v_yeni_seri text := nullif(trim(coalesce(p_yeni_seri_no, '')), '');
  v_yeni_model_ad text := nullif(trim(coalesce(p_yeni_model_ad, '')), '');
  v_stok_yetersiz boolean := false;
  v_servis_acildi boolean := false;
  v_eski_stoga_alindi boolean := false;
  v_sonuc_durum text;
  v_devices_exists boolean := false;
  v_customers_exists boolean := false;
  v_device_id uuid;
  v_customer_id uuid;
  v_takip_no text;
  v_hasar_notu text;
begin
  if p_iade_id is null then
    raise exception 'İade kaydı bulunamadı.';
  end if;

  select * into v_iade
    from public.stok_iade_degisim
   where id = p_iade_id
   for update;

  if not found then
    raise exception 'İade kaydı bulunamadı.';
  end if;

  if v_iade.durum in ('tamamlandi', 'reddedildi') then
    raise exception 'Bu kayıt zaten sonuçlandırılmış (%).', v_iade.durum;
  end if;

  if v_aksiyon not in ('ucret_iadesi_tamamla', 'degisim_tamamla', 'reddet') then
    raise exception 'Geçersiz aksiyon: %', p_aksiyon;
  end if;

  -- Reddetme
  if v_aksiyon = 'reddet' then
    update public.stok_iade_degisim
       set durum = 'reddedildi',
           hasar_notu = coalesce(v_not, hasar_notu),
           updated_at = now()
     where id = v_iade.id;

    perform public.ewatt_iade_bildirim_ekle(
      'İade Reddedildi',
      coalesce(v_iade.iade_kodu, 'IAD') || ' • ' || coalesce(v_iade.musteri_ad, '-') || ' • ' || coalesce(v_iade.model_ad, '-') || case when v_not is null then '' else ' • ' || v_not end,
      v_actor
    );

    return jsonb_build_object(
      'ok', true,
      'durum', 'reddedildi',
      'iade_kodu', v_iade.iade_kodu
    );
  end if;

  -- Değişim doğrulamaları
  if v_aksiyon = 'degisim_tamamla' then
    if p_yeni_model_id is null then
      raise exception 'Değişim için yeni cihaz modeli seçilmelidir.';
    end if;
    select * into v_yeni_model
      from public.stok_models
     where id = p_yeni_model_id
     for update;
    if not found then
      raise exception 'Seçilen yeni model bulunamadı.';
    end if;
    v_yeni_model_ad := coalesce(v_yeni_model_ad, v_yeni_model.kisa_ad);
  end if;

  -- Eski cihazı içeri al
  if v_iade.fiziksel_durum in ('saglam_sifir', 'kullanilmis_calisiyor') then
    -- Sağlam: stoğa geri al (+1)
    if v_iade.model_id is not null then
      update public.stok_models
         set hazir_stok = coalesce(hazir_stok, 0) + 1
       where id = v_iade.model_id;

      insert into public.stok_hareketler (part_id, model_id, miktar, neden, islem_id, olusturan)
      values (
        null,
        v_iade.model_id,
        1,
        'iade_giris',
        null,
        v_actor
      );
      v_eski_stoga_alindi := true;
    else
      v_eski_stoga_alindi := false;
    end if;
  else
    -- Arızalı/hasarlı: stoğa ekleme; Teknik Servis'e otomatik kayıt aç.
    v_devices_exists := to_regclass('public.devices') is not null;
    v_customers_exists := to_regclass('public.customers') is not null;

    if v_devices_exists and v_customers_exists then
      select id into v_customer_id
        from public.customers
       where lower(trim(coalesce(ad_soyad, ''))) = lower(trim(coalesce(v_iade.musteri_ad, '')))
         and coalesce(nullif(trim(telefon), ''), '') = coalesce(nullif(trim(v_iade.musteri_telefon), ''), '')
       limit 1;

      if v_customer_id is null then
        insert into public.customers (ad_soyad, telefon, adres)
        values (
          coalesce(nullif(trim(v_iade.musteri_ad), ''), 'İade Müşterisi'),
          nullif(trim(coalesce(v_iade.musteri_telefon, '')), ''),
          ''
        )
        returning id into v_customer_id;
      end if;

      v_takip_no := 'IAD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      v_hasar_notu := concat_ws(
        ' | ',
        'İade kodu: ' || coalesce(v_iade.iade_kodu, '-'),
        'Fiziksel durum: ' || coalesce(v_iade.fiziksel_durum, '-'),
        nullif(trim(coalesce(v_iade.hasar_notu, '')), '')
      );

      insert into public.devices (
        customer_id,
        takip_no,
        cihaz_adi,
        marka_model,
        seri_no,
        ariza,
        yapilan_islem,
        technician,
        durum,
        garanti_durumu,
        teslim_tarihi,
        kargo_firmasi,
        kargo_takip_no
      ) values (
        v_customer_id,
        v_takip_no,
        coalesce(nullif(trim(v_iade.model_ad), ''), 'EWatt Cihaz'),
        coalesce(nullif(trim(v_iade.model_ad), ''), null),
        nullif(trim(coalesce(v_iade.seri_no, '')), ''),
        v_hasar_notu,
        'İade/Değişimden otomatik servis kaydı',
        null,
        'in_repair',
        'Garanti Kapsamında',
        null,
        null,
        null
      )
      returning id into v_device_id;

      v_servis_acildi := true;

      if to_regclass('public.service_records') is not null then
        begin
          execute 'insert into public.service_records (device_id, durum, aciklama, created_at) values ($1, $2, $3, now())'
            using v_device_id, 'Bakılıyor', 'İade/Değişimden otomatik oluşturuldu: ' || coalesce(v_iade.iade_kodu, '-');
        exception when others then
          null;
        end;
      end if;
    end if;
  end if;

  -- Değişim: yeni cihazı stoktan düş
  if v_aksiyon = 'degisim_tamamla' then
    if coalesce(v_yeni_model.hazir_stok, 0) < 1 then
      v_stok_yetersiz := true;
    end if;

    update public.stok_models
       set hazir_stok = coalesce(hazir_stok, 0) - 1
     where id = v_yeni_model.id;

    insert into public.stok_hareketler (part_id, model_id, miktar, neden, islem_id, olusturan)
    values (
      null,
      v_yeni_model.id,
      -1,
      'degisim_cikis',
      null,
      v_actor
    );

    v_sonuc_durum := 'tamamlandi';

    update public.stok_iade_degisim
       set durum = v_sonuc_durum,
           yeni_model_id = v_yeni_model.id,
           yeni_model_ad = v_yeni_model_ad,
           yeni_seri_no = v_yeni_seri,
           hasar_notu = coalesce(v_not, hasar_notu),
           updated_at = now()
     where id = v_iade.id;

    perform public.ewatt_iade_bildirim_ekle(
      'Cihaz Değişimi Tamamlandı',
      coalesce(v_iade.iade_kodu, 'IAD') || ' • ' || coalesce(v_iade.musteri_ad, '-') || ' • Eski: ' || coalesce(v_iade.model_ad, '-') || ' → Yeni: ' || coalesce(v_yeni_model_ad, '-') || case when v_stok_yetersiz then ' • UYARI: Yeni model stoğu yetersizdi' else '' end,
      v_actor
    );

    return jsonb_build_object(
      'ok', true,
      'durum', v_sonuc_durum,
      'iade_kodu', v_iade.iade_kodu,
      'eski_stoga_alindi', v_eski_stoga_alindi,
      'servis_acildi', v_servis_acildi,
      'yeni_stok_dusuldu', true,
      'stok_yetersiz_uyarisi', v_stok_yetersiz
    );
  end if;

  -- Ücret iadesi tamamla
  v_sonuc_durum := 'tamamlandi';
  update public.stok_iade_degisim
     set durum = v_sonuc_durum,
         iade_tutari = coalesce(p_iade_tutari, iade_tutari),
         hasar_notu = coalesce(v_not, hasar_notu),
         updated_at = now()
   where id = v_iade.id;

  perform public.ewatt_iade_bildirim_ekle(
    'Ücret İadesi Tamamlandı',
    coalesce(v_iade.iade_kodu, 'IAD') || ' • ' || coalesce(v_iade.musteri_ad, '-') || ' • ' || coalesce(v_iade.model_ad, '-') || case when p_iade_tutari is not null then ' • Tutar: ' || trim(to_char(p_iade_tutari, 'FM999999999990D00')) || ' TL' else '' end || case when v_servis_acildi then ' • Arızalı cihaz servise yönlendirildi' else '' end,
    v_actor
  );

  return jsonb_build_object(
    'ok', true,
    'durum', v_sonuc_durum,
    'iade_kodu', v_iade.iade_kodu,
    'eski_stoga_alindi', v_eski_stoga_alindi,
    'servis_acildi', v_servis_acildi,
    'yeni_stok_dusuldu', false,
    'stok_yetersiz_uyarisi', false
  );
end;
$$;

revoke all on function public.stok_iade_tamamla(uuid, text, uuid, text, text, numeric, text, text) from public, anon;
grant execute on function public.stok_iade_tamamla(uuid, text, uuid, text, text, numeric, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
