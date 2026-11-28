export type UserRole = 'admin' | 'montaj';

/**
 * Artık hiçbir e-posta adresi kendiliğinden admin yetkisi almaz.
 * Roller Supabase `profiles.role` alanından gelir; e-posta tabanlı
 * otomatik yönetici ataması kaldırılmıştır.
 */
export const MONTAJ_EMAIL = 'ewattmontaj@gmail.com';

/** Bu hesabın admin yetkisi kaldırıldı; arayüzde her zaman `montaj` olarak okunur. */
export const DEMOTED_TO_MONTAJ_EMAIL = 'badralbadralmahmoud2003@gmail.com';

export function isDemotedToMontajEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === DEMOTED_TO_MONTAJ_EMAIL;
}

export function getRoleByEmail(_email?: string | null): UserRole {
  return 'montaj';
}

export const isAdmin = (_email?: string | null) => false;
