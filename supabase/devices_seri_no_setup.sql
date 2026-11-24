-- supabase/devices_seri_no_setup.sql
-- Yeni Cihaz Kaydı'nda okutulan EWA- seri numarasını teknik servis kaydıyla
-- birlikte saklamak için gerekli kolon. Mevcut kayıtlar UPDATE edilmez;
-- eski kayıtlarda seri numarası arıza/işlem metinlerinden bulunmaya devam eder.
--
-- Supabase SQL Editor'da çalıştırın.

alter table public.devices
  add column if not exists seri_no text;

create index if not exists devices_seri_no_idx
  on public.devices (seri_no)
  where seri_no is not null;

comment on column public.devices.seri_no is
  'Yeni Cihaz Kaydı barkod/seri numarası (ör. EWA-000003). Teknik servis sicili bu kolonla sorgulanır.';
