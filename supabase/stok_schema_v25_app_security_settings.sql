-- EWATT: Onay Yönetimi erişim PIN'i / uygulama güvenlik ayarları
-- Amaç: ApprovalManagement PIN'ini cihazlar arası ortak tutmak.

begin;

create table if not exists public.app_security_settings (
  setting_key text primary key,
  password_hash text not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.app_security_settings is 'Uygulama içi güvenlik ayarları (örn. onay yönetimi PIN hash).';

alter table public.app_security_settings enable row level security;

drop policy if exists ewatt_app_security_settings_select on public.app_security_settings;
create policy ewatt_app_security_settings_select
  on public.app_security_settings
  for select
  to authenticated
  using (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_app_security_settings_insert on public.app_security_settings;
create policy ewatt_app_security_settings_insert
  on public.app_security_settings
  for insert
  to authenticated
  with check (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_app_security_settings_update on public.app_security_settings;
create policy ewatt_app_security_settings_update
  on public.app_security_settings
  for update
  to authenticated
  using (public.ewatt_is_stok_admin_user())
  with check (public.ewatt_is_stok_admin_user());

drop policy if exists ewatt_app_security_settings_delete on public.app_security_settings;
create policy ewatt_app_security_settings_delete
  on public.app_security_settings
  for delete
  to authenticated
  using (public.ewatt_is_stok_admin_user());

notify pgrst, 'reload schema';

commit;
