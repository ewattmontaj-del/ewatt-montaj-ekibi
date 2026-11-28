import { AppUser } from '../types';

/** STOK & ÜRETİM yazma işlemlerinde gösterilen tek hata mesajı. */
export const STOK_ADMIN_REQUIRED_MESSAGE =
  'Bu işlem için yalnızca admin yetkisi gereklidir.';

/**
 * STOK & ÜRETİM yazma yetkisi yalnızca `admin` rolündedir.
 * `montaj`, `mudur`, `Yönetici`, `Müdür` ve diğer tüm roller salt okunurdur.
 */
export function isStokAdminUser(user?: AppUser | null): boolean {
  return String(user?.role ?? '').trim().toLowerCase() === 'admin';
}

/** Yetki yoksa standart mesajı fırlatır; API katmanı için tek nokta. */
export function assertStokAdmin(user?: AppUser | null): void {
  if (!isStokAdminUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}
