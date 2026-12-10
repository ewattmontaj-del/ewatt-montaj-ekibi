-- supabase/stok_schema_v32_urun_parca_foto.sql
alter table public.stok_parts add column if not exists image_url text;
alter table public.stok_models add column if not exists image_url text;
notify pgrst, 'reload schema';