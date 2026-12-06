-- =============================================================================
-- EWATT — Hedefli birim bildirimleri (v29)
-- =============================================================================
-- Çalıştırma: Supabase SQL Editor. v27 + v28'den SONRA uygulanır.
--
-- 1) `bildirimler.target`: bildirimin hedef birimi.
--    - smd  → SMD Atölyesi
--    - dip  → DIP Dizgi
--    - kk   → Montaj Ekibi + Müdür / Yönetici
--    - null → genel (herkes)
-- 2) `push_subscriptions.role` v22'de eklenmişti; OneSignal cihaz etiketi
--    `birim` istemci tarafında yazılır (smd / dip / dizgi / montaj / yonetici).
-- 3) `profiles.role` metin alanıdır; yeni 'smd' ve 'dip' değerleri için
--    ek kısıt gerekmez. Onay Yönetimi ekranından atanabilir.
--
-- Not: Uygulama `target` kolonu yoksa da çalışır; Supabase yazımı sessizce
-- atlanır ve yalnızca yerel bildirim listesi kullanılır.
-- =============================================================================

alter table public.bildirimler
  add column if not exists target text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'bildirimler_target_check'
  ) then
    alter table public.bildirimler
      add constraint bildirimler_target_check
      check (target is null or target in ('smd', 'dip', 'kk'));
  end if;
end $$;

create index if not exists bildirimler_target_created_idx
  on public.bildirimler (target, created_at desc);

notify pgrst, 'reload schema';
