-- ============================================================================
-- EWATT — badralbadralmahmoud2003@gmail.com hesabını `montaj` rolüne alır
-- ============================================================================
-- Supabase Dashboard > SQL Editor içinde BİR KEZ çalıştırın (idempotent).
-- Arayüz bu rolü zaten `montaj` olarak okur; bu dosya kalıcı veritabanı
-- kaydını da aynı hale getirir. auth.users şifrelerine dokunmaz.
-- ============================================================================

UPDATE public.profiles
SET role = 'montaj',
    approval_status = 'approved',
    is_founder = false,
    approved_at = COALESCE(approved_at, now()),
    updated_at = now()
WHERE lower(email) = 'badralbadralmahmoud2003@gmail.com';

-- Doğrulama
SELECT id, email, role, approval_status, is_founder
FROM public.profiles
WHERE lower(email) = 'badralbadralmahmoud2003@gmail.com';
