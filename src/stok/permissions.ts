import { AppUser } from '../types';
import { isStokAdminSessionEmail } from '../authService';
import { isDemotedToMontajEmail, isDizgiRole } from '../lib/roles';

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

/**
 * Dizgi Atölyesi: yalnızca onaylı `dizgi` hesabı SMD/DIP yürütme adımlarını
 * ilerletebilir. QC, ara stok çekme ve paket oluşturma/silme dahil değildir.
 */
export function isDizgiExecutionUser(user?: AppUser | null): boolean {
  if (!user || isDemotedToMontajEmail(user.email)) return false;
  return isDizgiRole(user.role) && user.approvalStatus === 'approved';
}

/** Yetki yoksa standart mesajı fırlatır; API katmanı için tek nokta. */
export function assertStokAdmin(user?: AppUser | null): void {
  if (!isStokAdminUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}

/**
 * SMD/DIP adım ilerletme kapısı: admin veya onaylı dizgi hesabı.
 * Oturumsuz `?dizgi=TOKEN` çağrıları RPC'de anon olarak kabul edilir.
 */
export function assertDizgiExecutionAccess(user?: AppUser | null): void {
  if (!isStokAdminUser(user) && !isDizgiExecutionUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}
