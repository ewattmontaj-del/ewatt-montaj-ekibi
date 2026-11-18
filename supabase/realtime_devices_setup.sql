-- ============================================================================
-- EWATT — SUPABASE REALTIME: devices TABLOSU
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın.
-- Dosya IDEMPOTENT'tir: tekrar çalıştırılabilir.
--
-- Neden gerekli?
--   Müşteri "Teslim Aldım" dediğinde admin panelinin sayfa yenilemeden
--   güncellenmesi için public.devices tablosunun supabase_realtime
--   publication'ına dahil olması gerekir.
--
-- Kontrol:
--   select * from pg_publication_tables
--   where pubname = 'supabase_realtime' and tablename = 'devices';
-- ============================================================================

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'devices'
  ) then
    alter publication supabase_realtime add table public.devices;
  end if;
end
$$;

-- UPDATE olaylarında eski kayıt bilgisinin de taşınması için.
alter table public.devices replica identity full;

-- PostgREST şema önbelleğini yenile.
notify pgrst, 'reload schema';
