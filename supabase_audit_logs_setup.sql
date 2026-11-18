-- ============================================================================
-- EWATT — İŞLEM GEÇMİŞİ (audit_logs) TABLOSU
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın.
-- Dosya IDEMPOTENT'tir: tekrar çalıştırılabilir.
--
-- NOT: Bu dosya mevcut tablolara / politikalara DOKUNMAZ.
--      Yalnızca audit_logs tablosunu ve okuma/yazma politikalarını oluşturur.
-- ============================================================================

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id text not null,
  action text not null,
  actor_email text not null,
  actor_name text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz default now()
);

alter table public.audit_logs enable row level security;

-- Aynı politika tekrar oluşturulmasın diye önce varsa silinir.
drop policy if exists "Herkes okuyabilir" on public.audit_logs;
create policy "Herkes okuyabilir" on public.audit_logs
  for select using (true);

drop policy if exists "Herkes yazabilir" on public.audit_logs;
create policy "Herkes yazabilir" on public.audit_logs
  for insert with check (true);

-- Tarihe göre hızlı sıralama için indeks
create index if not exists audit_logs_created_at_idx
  on public.audit_logs (created_at desc);

-- Doğrulama
select count(*) as toplam_kayit from public.audit_logs;
