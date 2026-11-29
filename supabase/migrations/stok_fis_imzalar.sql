-- EWATT: Stok Çıkış Fişi / Parça Çıkış Fişi / Cihaz Sicili dijital imzaları
--
-- PDF üretiminden önce alınan "Düzenleyen" ve "Teslim Alan" imzaları yalnızca
-- çıktıya değil, denetim için veritabanına da kaydedilir.
-- Her belge türü + belge anahtarı (stok_islemler.id veya cihaz seri no) için
-- tek kayıt tutulur; yeniden imzalama mevcut kaydı günceller.

begin;

create table if not exists public.fis_imzalar (
  id uuid primary key default gen_random_uuid(),
  document_type text not null check (
    document_type in ('stok_cikis', 'parca_cikis', 'cihaz_sicil')
  ),
  document_key text not null,
  editor_signature_base64 text not null,
  receiver_signature_base64 text not null,
  signed_at timestamptz not null default now(),
  signed_by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_type, document_key)
);

create index if not exists fis_imzalar_document_idx
  on public.fis_imzalar (document_type, document_key);

comment on table public.fis_imzalar is
  'Fiş/Cihaz Sicili PDF imzaları: düzenleyen, teslim alan, imzalanma zamanı ve imza sahipleri.';

alter table public.fis_imzalar enable row level security;

drop policy if exists ewatt_fis_imzalar_select on public.fis_imzalar;
create policy ewatt_fis_imzalar_select
  on public.fis_imzalar
  for select
  to authenticated
  using (true);

drop policy if exists ewatt_fis_imzalar_insert on public.fis_imzalar;
create policy ewatt_fis_imzalar_insert
  on public.fis_imzalar
  for insert
  to authenticated
  with check (true);

drop policy if exists ewatt_fis_imzalar_update on public.fis_imzalar;
create policy ewatt_fis_imzalar_update
  on public.fis_imzalar
  for update
  to authenticated
  using (true)
  with check (true);

notify pgrst, 'reload schema';

commit;
