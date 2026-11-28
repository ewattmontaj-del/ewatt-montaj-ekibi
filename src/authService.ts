import { AppUser, UserRole, UserTheme } from './types';
import { isDemotedToMontajEmail, isStokAdminEmail } from './lib/roles';
import { getSupabaseAuthHeaders } from './lib/apiAuth';

/**
 * E-posta tabanlı kalıcı yönetici listesi.
 * badralbadralmahmoud2003@gmail.com bu listeden çıkarıldı; hesabı artık `montaj`.
 */
export const PERMANENT_MANAGERS = [
  'ewattmontaj@gmail.com'
];

export function isPermanentManager(email?: string | null): boolean {
  if (!email) return false;
  return PERMANENT_MANAGERS.includes(email.trim().toLowerCase());
}

/**
 * Yalnızca STOK & ÜRETİM yazma yetkisi için oturum e-postası güvencesi.
 * `getCurrentUser()` / diğer sekmelerin rol davranışı değiştirilmez.
 */
export function isStokAdminSessionEmail(email?: string | null): boolean {
  return isStokAdminEmail(email);
}

const USER_SESSION_KEY = 'ewatt_auth_user_v1';

export function getCurrentUser(): AppUser | null {
  try {
    const raw = localStorage.getItem(USER_SESSION_KEY);
    if (!raw) return null;
    const user: AppUser = JSON.parse(raw);
    // Bu hesap artık yönetici değil: oturum aynaını her okunuşta `montaj` olarak normalize et.
    if (isDemotedToMontajEmail(user.email)) {
      user.role = 'montaj';
      user.isFounder = false;
    } else if (isPermanentManager(user.email)) {
      // Güvence: Eğer kalıcı yönetici ise asla pending/rejected kalmasın
      user.approvalStatus = 'approved';
      user.role = 'Yönetici';
      user.isFounder = true;
    }
    return user;
  } catch {
    return null;
  }
}

export function setCurrentUser(user: AppUser | null): void {
  try {
    if (user) {
      localStorage.setItem(USER_SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export async function registerApi(payload: {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  avatar?: string;
}): Promise<{ status: 'approved' | 'pending'; user: AppUser; message: string }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Kayıt sırasında bir hata oluştu');
  }

  // Save session so if user refreshes or closes phone, status persists
  setCurrentUser(data.user);
  return data;
}

export async function loginApi(credentials: {
  email: string;
  password: string;
}): Promise<{ status: 'approved' | 'pending' | 'rejected'; user: AppUser; message: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Giriş yapılamadı');
  }

  setCurrentUser(data.user);
  return data;
}

export async function checkUserStatusApi(userId: string): Promise<AppUser | null> {
  try {
    const res = await fetch(`/api/auth/user/${userId}`, {
      headers: await getSupabaseAuthHeaders(),
    });
    if (!res.ok) return null;
    const user = await res.json();
    setCurrentUser(user);
    return user;
  } catch {
    return null;
  }
}

export async function updateProfileApi(payload: {
  id: string;
  fullName?: string;
  email?: string;
  avatar?: string;
  password?: string;
  theme?: UserTheme;
}): Promise<AppUser> {
  const res = await fetch('/api/auth/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...(await getSupabaseAuthHeaders()) },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Profil güncellenemedi');
  }

  setCurrentUser(data);
  return data;
}

export async function updateUserThemeApi(
  id: string,
  theme: UserTheme
): Promise<AppUser> {
  const res = await fetch('/api/auth/theme', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...(await getSupabaseAuthHeaders()) },
    body: JSON.stringify({ id, theme }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Tema güncellenemedi');
  }

  setCurrentUser(data);
  return data;
}

export async function updateUserByManagerApi(
  id: string,
  payload: { fullName?: string; email?: string; role?: UserRole }
): Promise<AppUser> {
  const res = await fetch(`/api/users/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...(await getSupabaseAuthHeaders()) },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Kullanıcı güncellenemedi');
  }
  return data.user;
}

export async function fetchUsersApi(): Promise<AppUser[]> {
  try {
    const res = await fetch('/api/users', { headers: await getSupabaseAuthHeaders() });
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}

export async function approveUserApi(userId: string, approverName: string): Promise<AppUser> {
  const res = await fetch(`/api/users/${userId}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await getSupabaseAuthHeaders()) },
    body: JSON.stringify({ approverName }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Onaylama başarısız oldu');
  }
  return data.user;
}

export async function rejectUserApi(userId: string): Promise<AppUser> {
  const res = await fetch(`/api/users/${userId}/reject`, {
    method: 'POST',
    headers: await getSupabaseAuthHeaders(),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Reddetme başarısız oldu');
  }
  return data.user;
}

export async function deleteUserApi(userId: string): Promise<boolean> {
  const res = await fetch(`/api/users/${userId}`, {
    method: 'DELETE',
    headers: await getSupabaseAuthHeaders(),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Kullanıcı silinemedi');
  }
  return true;
}
