export type UserRole = 'admin' | 'montaj' | 'dizgi' | 'smd' | 'dip';

/** Kayıt / Onay Yönetimi'nde kullanılan tek görev listesi. */
export const ROLE_OPTIONS = [
  { value: 'Montaj Ekibi', label: 'Montaj Ekibi' },
  { value: 'Müdür', label: 'Müdür / Yönetici' },
  { value: 'smd', label: 'SMD Atölyesi' },
  { value: 'dip', label: 'DIP Dizgi' },
  { value: 'dizgi', label: 'Dizgi Atölyesi (Genel)' },
] as const;

/** Bildirim hedeflemesinde kullanılan birim etiketi. */
export type BildirimBirimi = 'smd' | 'dip' | 'dizgi' | 'montaj' | 'yonetici';

/** Değiştirilemez kalıcı yönetici hesabı. DB'den farklı rol gelse bile istemci admin olarak çözümler. */
export const PERMANENT_ADMIN_EMAIL = 'ewattmontaj@gmail.com';
/** Geriye dönük uyumluluk. */
export const MONTAJ_EMAIL = PERMANENT_ADMIN_EMAIL;

export function isPermanentAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === PERMANENT_ADMIN_EMAIL;
}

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
export const STOK_ADMIN_EMAILS = [PERMANENT_ADMIN_EMAIL, 'aktifses@gmail.com'];

export function isStokAdminEmail(email?: string | null): boolean {
  if (!email || isDemotedToMontajEmail(email)) return false;
  return STOK_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export function getRoleByEmail(_email?: string | null): UserRole {
  return 'montaj';
}

export const isAdmin = (_email?: string | null) => false;

/** Rolü küçük harfe indirger; 'Dizgi Atölyesi' gibi eski etiketleri de tanır. */
export function normalizeRole(role?: string | null): string {
  return String(role ?? '')
    .trim()
    .toLocaleLowerCase('tr');
}

/** Dizgi atölyesi hesabı: uygulama içinde yalnızca dizgi ekranına erişir. */
export function isDizgiRole(role?: string | null): boolean {
  const normalized = normalizeRole(role);
  return (
    normalized === 'dizgi' ||
    normalized === 'dizgi atölyesi' ||
    normalized === 'smd' ||
    normalized === 'dip'
  );
}

/** SMD Atölyesi alt birimi. */
export function isSmdRole(role?: string | null): boolean {
  return normalizeRole(role) === 'smd';
}

/** DIP Dizgi alt birimi. */
export function isDipRole(role?: string | null): boolean {
  return normalizeRole(role) === 'dip';
}

/**
 * Rolü bildirim birimine çevirir.
 * Eski `dizgi` hesabı genel atölyedir; hem SMD hem DIP bildirimlerini görür.
 */
export function notificationUnit(role?: string | null): BildirimBirimi {
  const normalized = normalizeRole(role);
  if (normalized === 'smd' || normalized.includes('smd')) return 'smd';
  if (normalized === 'dip' || normalized.includes('dip')) return 'dip';
  if (normalized === 'dizgi' || normalized.includes('dizgi')) return 'dizgi';
  if (normalized === 'montaj' || normalized.includes('montaj')) return 'montaj';
  return 'yonetici';
}

/** Kullanıcıya gösterilen görev etiketi; veritabanındaki ham değer asla sızmaz. */
export function roleLabel(role?: string | null): string {
  const normalized = normalizeRole(role);
  if (normalized === 'smd') return 'SMD Atölyesi';
  if (normalized === 'dip') return 'DIP Dizgi';
  if (normalized === 'dizgi' || normalized === 'dizgi atölyesi') return 'Dizgi Atölyesi (Genel)';
  if (normalized === 'montaj') return 'Montaj Ekibi';
  if (normalized === 'admin' || normalized === 'yönetici') return 'Müdür / Yönetici';
  if (normalized === 'müdür') return 'Müdür / Yönetici';
  return String(role ?? '').trim() || '—';
}
