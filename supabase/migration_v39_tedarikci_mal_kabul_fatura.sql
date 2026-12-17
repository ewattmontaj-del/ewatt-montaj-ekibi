-- supabase/migration_v39_tedarikci_mal_kabul_fatura.sql
-- Stok & Üretim modülü v39: tedarikçi mal kabul + fatura/irsaliye girişi.
--
-- Bu dosya yalnızca Supabase SQL Editor üzerinde BİR KEZ çalıştırılır.
-- Agent tarafından canlı veritabanına bağlanılmaz; mevcut migration dosyaları
-- değiştirilmez. Tüm değişiklikler tekrar çalıştırılabilir (idempotent) ve
-- mevcut kayıtları korur.
--
-- Yapılanlar:
--   1) stok_islemler üzerinde eksik fatura/tedarikçi kolonları eklenir.
--   2) Fatura PDF/görsel dosyaları için "stok-faturalar" storage bucket'ı ve
--      authenticated okuma/yükleme RLS politikaları oluşturulur.
--   3) public.stok_tedarikci_mal_kabul(...) RPC'si: tek transaction içinde
--      stok_islemler + stok_islem_kalemleri + stok_hareketler yazar ve
--      stok_parts.stok değerini artırır.

begin;

-- ============================================================================
-- 1) KOLONLAR
-- ----------------------------------------------------------------------------
-- fatura_no ve fatura_tarihi daha önceki sürümlerde (v2/v4/v5/v7) zaten
-- tanımlanmış olabilir; ADD COLUMN IF NOT EXISTS mevcut veriyi korur.
-- ============================================================================
alter table public.stok_islemler add column if not exists tedarikci text;
alter table public.stok_islemler add column if not exists fatura_no text;
alter table public.stok_islemler add column if not exists fatura_tarihi date;
alter table public.stok_islemler add column if not exists fatura_url text;
alter table public.stok_islemler add column if not exists fatura_dosya_adi text;

create index if not exists stok_islemler_tedarikci_idx
  on public.stok_islemler (tedarikci);
create index if not exists stok_islemler_fatura_no_idx
  on public.stok_islemler (fatura_no);

comment on column public.stok_islemler.tedarikci is
  'Mal kabulde fatura/irsaliyeyi veren tedarikçi firma (serbest metin).';
comment on column public.stok_islemler.fatura_url is
  'stok-faturalar bucket''ında saklanan fatura dosyasının herkese açık URL''si.';
comment on column public.stok_islemler.fatura_dosya_adi is
  'Yüklenen orijinal fatura dosya adı.';

-- ============================================================================
-- 2) STORAGE: stok-faturalar
-- ----------------------------------------------------------------------------
-- public = true: fiş/fatura ekranındaki "Görüntüle / İndir" bağlantıları
-- oturumsuz sekmede de açılabilsin. Yazma ise RLS ile authenticated'a açıktır.
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'stok-faturalar',
  'stok-faturalar',
  true,
  20971520, -- 20 MB
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do nothing;

-- Eski/çakışan policy adları varsa kaldır; aşağıda aynı adlarla yeniden kur.
drop policy if exists ewatt_v39_stok_faturalar_select on storage.objects;
create policy ewatt_v39_stok_faturalar_select
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'stok-faturalar');

drop policy if exists ewatt_v39_stok_faturalar_insert on storage.objects;
create policy ewatt_v39_stok_faturalar_insert
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'stok-faturalar');

drop policy if exists ewatt_v39_stok_faturalar_update on storage.objects;
create policy ewatt_v39_stok_faturalar_update
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'stok-faturalar')
  with check (bucket_id = 'stok-faturalar');

drop policy if exists ewatt_v39_stok_faturalar_delete on storage.objects;
create policy ewatt_v39_stok_faturalar_delete
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'stok-faturalar');

-- ============================================================================
-- 3) ATOMİK MAL KABUL RPC
-- ----------------------------------------------------------------------------
-- p_kalemler biçimi:
--   [{"part_id": "<uuid>", "miktar": 12}, {...}]
-- Her satır için:
--   * stok_islem_kalemleri -> pozitif miktar
--   * stok_hareketler      -> neden 'giris', pozitif miktar
--   * stok_parts.stok      -> miktar kadar artırılır
-- Hata olursa function transaction'ı geri alınır; hiçbir stok değişmez.
-- ============================================================================
create or replace function public.stok_tedarikci_mal_kabul(
  p_tedarikci text,
  p_fatura_no text,
  p_fatura_tarihi date,
  p_not text default null,
  p_fatura_url text default null,
  p_fatura_dosya_adi text default null,
  p_kalemler jsonb default '[]'::jsonb,
  p_olusturan text default null
) returns jsonb
language plpgsql
as $$
declare
  v_islem_id uuid;
  v_kalem record;
  v_kilit uuid;
  v_tedarikci text := nullif(trim(coalesce(p_tedarikci, '')), '');
  v_fatura_no text := nullif(trim(coalesce(p_fatura_no, '')), '');
  v_not text := nullif(trim(coalesce(p_not, '')), '');
  v_fatura_url text := nullif(trim(coalesce(p_fatura_url, '')), '');
  v_fatura_dosya_adi text := nullif(trim(coalesce(p_fatura_dosya_adi, '')), '');
  v_olusturan text := nullif(trim(coalesce(p_olusturan, '')), '');
  v_kalem_sayisi integer := 0;
  v_toplam_adet integer := 0;
begin
  if v_tedarikci is null then
    raise exception 'Tedarikçi firma zorunludur.';
  end if;

  if v_fatura_no is null then
    raise exception 'Fatura / İrsaliye numarası zorunludur.';
  end if;

  if p_fatura_tarihi is null then
    raise exception 'Geliş tarihi zorunludur.';
  end if;

  if p_kalemler is null
     or jsonb_typeof(p_kalemler) <> 'array'
     or jsonb_array_length(p_kalemler) = 0 then
    raise exception 'En az bir gelen malzeme satırı gerekir.';
  end if;

  insert into public.stok_islemler (
    hedef,
    musteri_adi,
    not_metni,
    fatura_no,
    fatura_tarihi,
    tedarikci,
    fatura_url,
    fatura_dosya_adi,
    olusturan
  )
  values (
    'tedarikci_mal_kabul',
    null,
    v_not,
    v_fatura_no,
    p_fatura_tarihi,
    v_tedarikci,
    v_fatura_url,
    v_fatura_dosya_adi,
    v_olusturan
  )
  returning id into v_islem_id;

  for v_kalem in
    select
      nullif(trim(elem->>'part_id'), '')::uuid as part_id,
      coalesce((elem->>'miktar')::integer, 0) as miktar
    from jsonb_array_elements(p_kalemler) as elem
  loop
    if v_kalem.part_id is null then
      raise exception 'Malzeme satırında parça seçilmedi.';
    end if;

    if v_kalem.miktar <= 0 then
      raise exception 'Malzeme miktarı 0''dan büyük olmalıdır.';
    end if;

    -- Aynı parçaya ait eşzamanlı hareketlerin birbirini ezmemesi için satır kilidi.
    select id into v_kilit
      from public.stok_parts
     where id = v_kalem.part_id
     for update;

    if not found then
      raise exception 'Parça bulunamadı: %', v_kalem.part_id;
    end if;

    insert into public.stok_islem_kalemleri (islem_id, part_id, miktar, renk)
    values (v_islem_id, v_kalem.part_id, v_kalem.miktar, null);

    insert into public.stok_hareketler
      (part_id, model_id, miktar, neden, islem_id, olusturan)
    values
      (v_kalem.part_id, null, v_kalem.miktar, 'giris', v_islem_id, v_olusturan);

    update public.stok_parts
       set stok = stok + v_kalem.miktar
     where id = v_kalem.part_id;

    v_kalem_sayisi := v_kalem_sayisi + 1;
    v_toplam_adet := v_toplam_adet + v_kalem.miktar;
  end loop;

  return jsonb_build_object(
    'islem_id', v_islem_id,
    'hedef', 'tedarikci_mal_kabul',
    'kalem_sayisi', v_kalem_sayisi,
    'toplam_adet', v_toplam_adet,
    'fatura_no', v_fatura_no,
    'tedarikci', v_tedarikci,
    'fatura_url', v_fatura_url
  );
end;
$$;

grant execute on function public.stok_tedarikci_mal_kabul(
  text, text, date, text, text, text, jsonb, text
) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
