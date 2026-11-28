import { AppUser } from '../types';
import { isStokAdminSessionEmail } from '../authService';
import { isDemotedToMontajEmail } from '../lib/roles';

/** STOK & ÜRETİM yazma işlemlerinde gösterilen tek hata mesajı. */
export const STOK_ADMIN_REQUIRED_MESSAGE =
  'Bu işlem için yalnızca admin yetkisi gereklidir.';

/**
 * YALNIZCA STOK & ÜRETİM yazma yetkisi.
 * `profiles.role = admin` veya `is_founder = true` veya stok admin e-postası
 * yeterlidir. Demote edilen badral hesabı her yoluyla salt okunur kalır.
 * Diğer sekmelerin rol/görev yetkileri bu fonksiyondan etkilenmez.
 */
export function isStokAdminUser(user?: AppUser | null): boolean {
  if (!user || isDemotedToMontajEmail(user.email)) return false;
  const role = String(user.role ?? '').trim().toLowerCase();
  return role === 'admin' || user.isFounder === true || isStokAdminSessionEmail(user.email);
}

/** Yetki yoksa standart mesajı fırlatır; API katmanı için tek nokta. */
export function assertStokAdmin(user?: AppUser | null): void {
  if (!isStokAdminUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}
