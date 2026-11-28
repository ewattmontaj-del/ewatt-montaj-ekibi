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

/**
 * YALNIZCA `STOK & ÜRETİM` yazma kapısı için e-posta güvencesi.
 * Genel rol ataması (diğer sekmeler) e-postadan etkilenmez.
 */
export const STOK_ADMIN_EMAILS = ['ewattmontaj@gmail.com', 'aktifses@gmail.com'];

export function isStokAdminEmail(email?: string | null): boolean {
  if (!email || isDemotedToMontajEmail(email)) return false;
  return STOK_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export function getRoleByEmail(_email?: string | null): UserRole {
  return 'montaj';
}

export const isAdmin = (_email?: string | null) => false;
