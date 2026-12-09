-- supabase/stok_schema_v31_test_raporu.sql
-- EWatt barkodla test raporu: her test sonucu cihazın seri numarasına bağlı
-- olarak saklanır ve Cihaz Sicili ekranında görüntülenir.
--
-- Yeni tablo: public.stok_test_raporlari
--   * seri_no      : Test edilen cihazın seri numarası (stok_cihazlar.seri_no).
--   * cihaz_id     : İlgili stok_cihazlar kaydı; cihaz silinirse null olur.
--   * model        : Test anındaki model adı (cihaz silinse de rapor okunur).
--   * test_standi  : Test standı / türü (ör. ZJ-LH820C Yük & Yaşlandırma Testi).
--   * voltaj       : Ölçülen voltaj (V).
--   * sure_dk      : Test süresi (dakika).
--   * sonuc        : GECTI | KALDI.
--   * aciklama     : İsteğe bağlı operatör notu.
--   * operator     : Testi yapan kullanıcı.
--   * test_tarihi  : Test zamanı (varsayılan: now()).
--
-- Ön koşul: supabase/stok_schema.sql uygulanmış olmalı.
-- Supabase SQL Editor'da bir kez çalıştırın. Canlıya otomatik uygulanmaz.

begin;

create table if not exists public.stok_test_raporlari (
  id uuid primary key default gen_random_uuid(),
  seri_no text not null,
  cihaz_id uuid references public.stok_cihazlar(id) on delete set null,
  model text,
  test_standi text not null default 'ZJ-LH820C Yük & Yaşlandırma Testi',
  voltaj numeric(8, 2),
  sure_dk integer,
  sonuc text not null check (sonuc in ('GECTI', 'KALDI')),
  aciklama text,
  operator text,
  test_tarihi timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists stok_test_raporlari_seri_idx
  on public.stok_test_raporlari (seri_no, test_tarihi desc);

comment on table public.stok_test_raporlari is
  'Cihaz sicilinde görüntülenen barkodla test raporları (stand, voltaj, süre, sonuç, operatör).';

alter table public.stok_test_raporlari enable row level security;

revoke all on public.stok_test_raporlari from public, anon;
grant select, insert, update, delete on public.stok_test_raporlari to authenticated, service_role;

drop policy if exists ewatt_test_raporlari_select on public.stok_test_raporlari;
create policy ewatt_test_raporlari_select
  on public.stok_test_raporlari
  for select
  to authenticated
  using (auth.uid() is not null);

drop policy if exists ewatt_test_raporlari_insert on public.stok_test_raporlari;
create policy ewatt_test_raporlari_insert
  on public.stok_test_raporlari
  for insert
  to authenticated
  with check (auth.uid() is not null);

drop policy if exists ewatt_test_raporlari_update on public.stok_test_raporlari;
create policy ewatt_test_raporlari_update
  on public.stok_test_raporlari
  for update
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

drop policy if exists ewatt_test_raporlari_delete on public.stok_test_raporlari;
create policy ewatt_test_raporlari_delete
  on public.stok_test_raporlari
  for delete
  to authenticated
  using (auth.uid() is not null);

commit;

notify pgrst, 'reload schema';
