/**
 * Ortak yetki yardımcıları.
 *
 * Arayüzdeki kontroller yalnızca kullanıcı deneyimi içindir; asıl sınır
 * Supabase RLS politikalarındadır (bkz. supabase_rls_setup.sql ve
 * supabase_device_prices_setup.sql).
 *
 * E-posta tabanlı rol kısıtlaması kaldırıldı; roller veritabanındaki
 * `profiles.role` alanından gelir.
 */
import { AppUser } from './types';

/** Yönetici / Müdür / kurucu mu? (fiyat ve stok yazma yetkisi) */
export function isManagerUser(user?: AppUser | null): boolean {
  if (!user) return false;
  return (
    user.role === 'Yönetici' ||
    user.role === 'Müdür' ||
    user.role === 'admin' ||
    !!user.isFounder
  );
}

/** Onaylanmış kullanıcı mı? (okuma + tüketim kaydı) */
export function isApprovedUser(user?: AppUser | null): boolean {
  if (!user) return false;
  return user.approvalStatus === 'approved';
}

/** Müdür/yönetici: fiyat görebilir ve girebilir. */
export function canSeePrices(user?: AppUser | null): boolean {
  return isManagerUser(user);
}
