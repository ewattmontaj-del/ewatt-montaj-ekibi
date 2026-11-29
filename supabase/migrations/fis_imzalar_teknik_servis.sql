-- EWATT: fis_imzalar check constraint'ine Teknik Servis Fişi'ni ekle.
-- Mevcut unique constraint (document_type, document_key) ve RLS politikaları
-- korunur; yalnızca document_type için izin verilen değerler genişletilir.

begin;

alter table public.fis_imzalar
  drop constraint if exists fis_imzalar_document_type_check;

alter table public.fis_imzalar
  add constraint fis_imzalar_document_type_check
  check (
    document_type in ('stok_cikis', 'parca_cikis', 'cihaz_sicil', 'teknik_servis')
  );

commit;
