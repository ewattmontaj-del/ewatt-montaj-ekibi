export type UserRole = 'admin' | 'montaj';

export const ADMIN_EMAIL = 'badralbadralmahmoud2003@gmail.com';
export const MONTAJ_EMAIL = 'ewattmontaj@gmail.com';

export function getRoleByEmail(email: string | null | undefined): UserRole {
  if (!email) return 'montaj';
  if (email.toLowerCase() === ADMIN_EMAIL) return 'admin';
  return 'montaj';
}

export const isAdmin = (email: string | null | undefined) => getRoleByEmail(email) === 'admin';
