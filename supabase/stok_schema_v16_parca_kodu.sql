-- supabase/stok_schema_v16_parca_kodu.sql
-- EWatt stok: elektronik kartlar ve diğer malzemeler için isteğe bağlı
-- "Malzeme / Kart Kodu" alanı.
--
--   * Mevcut satırlarda kolon NULL olarak açılır; hiçbir veri dönüştürülmez.
--   * Eski aksesuar kodları parça adının sonundaki [KOD] ekiyle okunmaya devam eder.
--   * Uygulama kodları kaydederken trim().toUpperCase() standardını uygular.
--
-- Supabase SQL Editor'da bir kez çalıştırın. Geriye dönük uyumludur,
-- tekrar çalıştırıldığında hata vermez.

alter table public.stok_parts add column if not exists kod text;

comment on column public.stok_parts.kod is
  'İsteğe bağlı malzeme / kart kodu (örn. PCB-22E-V2). Boşsa NULL.';
