-- ============================================================================
-- EWATT — devices (ve ilgili tablolar) TABLO YETKİLERİ DÜZELTMESİ
-- ============================================================================
-- Amaç:
--   `42501 permission denied for table devices` hatasını, RLS politikalarına
--   dokunmadan yalnızca tablo seviyesindeki GRANT'leri düzelterek gidermek.
--
-- Kök neden (canlı veritabanı incelemesi — pg_class.relacl):
--   devices          -> authenticated=arwdDxtm, anon YOK (RLS açık)
--   customers        -> authenticated=arwdDxtm, anon YOK (RLS açık)
--   device_prices    -> authenticated=arwdDxtm, anon YOK (RLS açık)
--   stock_movements  -> authenticated=arwdDxtm, anon YOK (RLS açık)
--   fis_imzalar      -> authenticated + anon = arwdDxtm (anon gereksiz)
--   service_records  -> authenticated + anon = arwdDxtm (anon gereksiz;
--                       ayrıca PUBLIC için "open" ALL politikası var)
--
-- Sonuç:
--   * `devices` için `authenticated` yetkisi zaten tam. Konsoldaki
--     `42501 permission denied for table devices` hatası, Supabase Auth
--     oturumu hazır olmadan atılan isteğin `anon` rolüyle çalışmasından
--     kaynaklanıyor. Uygulama tarafında devices istekleri oturum hazır olana
--     kadar bekletilerek bu istek tamamen kaldırıldı.
--   * `fis_imzalar` ve `service_records` tablolarında `anon` / `PUBLIC`
--     erişimi gereksiz yere açık. Bu migration tablo yetkilerini kaldırır;
--     RLS politikalarına dokunmaz.
--   * `authenticated` yetkileri yine de idempotent olarak yeniden verilir;
--     böylece ileride bir tablo yeniden oluşturulursa aynı hata oluşmaz.
--
-- Bu migration:
--   * Yalnızca tablo/şema GRANT'lerini düzenler.
--   * Hiçbir RLS politikasını oluşturmaz, silmez veya değiştirmez.
--   * `authenticated` rolüne uygulamanın gerçekten kullandığı CRUD yetkilerini
--     verir. Satır bazlı erişim mevcut RLS politikalarıyla sınırlı kalır.
--   * `anon` / `PUBLIC` rollerinin iç tablolara doğrudan erişimini kaldırır.
--   * Idempotenttir: birden fazla kez çalıştırılabilir.
--
-- Uygulama: Supabase SQL Editor'de bu dosyayı manuel çalıştırın.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0) TEŞHİS (isteğe bağlı — migration'dan önce ayrı ayrı çalıştırabilirsiniz)
-- ----------------------------------------------------------------------------
-- Mevcut tablo yetkileri:
--   select grantee, privilege_type
--     from information_schema.role_table_grants
--    where table_schema = 'public'
--      and table_name = 'devices'
--    order by grantee, privilege_type;
--
-- RLS açık mı?
--   select c.relname as table_name,
--          c.relrowsecurity as rls_enabled,
--          c.relforcerowsecurity as rls_forced
--     from pg_class c
--     join pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public'
--      and c.relname in (
--        'devices', 'customers', 'fis_imzalar',
--        'service_records', 'stock_movements', 'device_prices'
--      )
--    order by c.relname;

begin;

do $$
declare
  t text;
  privs text;
begin
  -- Uygulamanın doğrudan okuduğu / yazdığı tablolar.
  -- `service_records` canlı veritabanında yoksa sessizce atlanır.
  foreach t in array array[
    'devices',
    'customers',
    'fis_imzalar',
    'service_records',
    'stock_movements',
    'device_prices'
  ]
  loop
    if to_regclass('public.' || t) is null then
      raise notice 'ATLANDI (tablo yok): public.%', t;
      continue;
    end if;

    -- Anon ve PUBLIC için doğrudan tablo erişimini kapat.
    -- (Herkese açık takip akışı SECURITY DEFINER RPC üzerinden çalışır.)
    execute format('revoke all on public.%I from anon, PUBLIC', t);

    -- Uygulamada gerçekten kullanılan yetkiler:
    --   devices / customers / device_prices -> admin silme akışı da var.
    --   fis_imzalar / stock_movements       -> upsert/insert + select/update.
    privs := case
      when t in ('devices', 'customers', 'device_prices')
        then 'select, insert, update, delete'
      else
        'select, insert, update'
    end;

    execute format('grant %s on public.%I to authenticated', privs, t);
    execute format('grant all privileges on public.%I to service_role', t);

    raise notice 'GRANT tamam: public.% -> authenticated (%)', t, privs;
  end loop;
end
$$;

-- PostgREST şema önbelleğini tazele.
notify pgrst, 'reload schema';

commit;
