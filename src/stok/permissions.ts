import { AppUser } from '../types';
import { isStokAdminSessionEmail } from '../authService';
import { isDemotedToMontajEmail, isDizgiRole, isSmdRole, isDipRole } from '../lib/roles';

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
 * SMD Atölyesi: yalnızca onaylı `smd` hesabı SMD aşamalarını
 * (teslim alma, dizgi başlatma, tamamlama/ara stoğa alma) ilerletebilir.
 * DIP ve KK işlemlerini YAPAMAZ.
 */
export function isSmdExecutionUser(user?: AppUser | null): boolean {
  if (!user || isDemotedToMontajEmail(user.email)) return false;
  return isSmdRole(user.role) && user.approvalStatus === 'approved';
}

/**
 * DIP Dizgi: yalnızca onaylı `dip` hesabı DIP aşamalarını
 * (teslim alma, dizgi başlatma, tamamlama/KK'ya gönderme) ilerletebilir.
 * SMD ve KK işlemlerini YAPAMAZ.
 */
export function isDipExecutionUser(user?: AppUser | null): boolean {
  if (!user || isDemotedToMontajEmail(user.email)) return false;
  return isDipRole(user.role) && user.approvalStatus === 'approved';
}

/**
 * Dizgi Atölyesi (eski genel atölye): onaylı `dizgi` hesabı
 * hem SMD hem DIP adımlarını ilerletebilir (geri uyumluluk).
 * Yeni `smd`/`dip` rolleri bu kapsama GİRMEZ.
 */
export function isDizgiExecutionUser(user?: AppUser | null): boolean {
  if (!user || isDemotedToMontajEmail(user.email)) return false;
  // Sadece ham 'dizgi' rolü (eski genel atölye) - smd/dip hariç
  const normalized = String(user.role ?? '').trim().toLowerCase();
  return normalized === 'dizgi' && user.approvalStatus === 'approved';
}

/** Yetki yoksa standart mesajı fırlatır; API katmanı için tek nokta. */
export function assertStokAdmin(user?: AppUser | null): void {
  if (!isStokAdminUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}

/**
 * SMD adım ilerletme kapısı: admin veya onaylı SMD/Dizgi hesabı.
 * Oturumsuz `?dizgi=TOKEN` çağrıları RPC'de anon olarak kabul edilir.
 */
export function assertSmdExecutionAccess(user?: AppUser | null): void {
  if (!isStokAdminUser(user) && !isSmdExecutionUser(user) && !isDizgiExecutionUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}

/**
 * DIP adım ilerletme kapısı: admin veya onaylı DIP/Dizgi hesabı.
 * Oturumsuz `?dizgi=TOKEN` çağrıları RPC'de anon olarak kabul edilir.
 */
export function assertDipExecutionAccess(user?: AppUser | null): void {
  if (!isStokAdminUser(user) && !isDipExecutionUser(user) && !isDizgiExecutionUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}

/**
 * KK (Kalite Kontrol) adım ilerletme kapısı: yalnızca admin.
 * SMD/DIP/Dizgi kullanıcıları KK yapamaz.
 */
export function assertKkExecutionAccess(user?: AppUser | null): void {
  if (!isStokAdminUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}

/**
 * Genel dizgi yürütme erişimi (eski fonksiyon - geriye dönük uyumluluk için).
 * Yeni kod assertSmdExecutionAccess / assertDipExecutionAccess / assertKkExecutionAccess kullanmalı.
 */
export function assertDizgiExecutionAccess(user?: AppUser | null): void {
  if (!isStokAdminUser(user) && !isDizgiExecutionUser(user)) {
    throw new Error(STOK_ADMIN_REQUIRED_MESSAGE);
  }
}
