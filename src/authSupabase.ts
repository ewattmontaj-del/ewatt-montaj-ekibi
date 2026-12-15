/**
 * Supabase Auth "tam geçiş" yardımcı modülü.
 *
 * Giriş / kayıt / oturum geri yükleme ve profiles tablosu işlemleri burada toplanmıştır.
 * Roller, onay durumu ve görünen ad artık Supabase `profiles` tablosunda tutulur;
 * e-posta + şifre + uid ise Supabase Auth tarafındadır.
 * (Eski Express / data/users.json tabanlı authService.ts yalnızca geriye dönük
 *  uyumluluk için durur; giriş akışı artık burayı kullanır.)
 */
import { supabase } from './supabaseClient';
import { bildirimGonder } from '../utils/bildirim';
import { logAction } from './lib/access';
import { AppUser, UserRole, UserApprovalStatus, UserTheme } from './types';
import { isDemotedToMontajEmail, isPermanentAdminEmail, isStokAdminEmail } from './lib/roles';

export interface ProfileRow {
  id: string;
  email?: string | null;
  full_name: string;
  role: UserRole;
  avatar?: string | null;
  approval_status: UserApprovalStatus;
  is_founder: boolean;
  theme: UserTheme;
  approved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export function profileRowToAppUser(row: ProfileRow, fallbackEmail?: string): AppUser {
  const email = (row.email || fallbackEmail || '').trim().toLowerCase();
  const permanentAdmin = isPermanentAdminEmail(email);
  const montajOnly = !permanentAdmin && isDemotedToMontajEmail(email);
  return {
    id: row.id,
    fullName: row.full_name,
    email,
    role: permanentAdmin ? 'admin' : montajOnly ? 'montaj' : row.role,
    // Hazır avatar görseli atanmaz: fotoğraf yoksa arayüzde baş harfler gösterilir.
    avatar: row.avatar || '',
    approvalStatus: permanentAdmin ? 'approved' : row.approval_status,
    theme: row.theme,
    isFounder: permanentAdmin ? true : montajOnly ? false : row.is_founder,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Supabase `profiles` satırından yalnızca STOK & ÜRETİM yazma yetkisini okur.
 * Profil -> AppUser eşlemesi ve diğer sekmelerin yetkileri değiştirilmez.
 */
export function isStokAdminProfile(
  profile?: Pick<ProfileRow, 'email' | 'role' | 'is_founder'> | null
): boolean {
  if (!profile || isDemotedToMontajEmail(profile.email)) return false;
  const role = String(profile.role ?? '').trim().toLowerCase();
  return role === 'admin' || profile.is_founder === true || isStokAdminEmail(profile.email);
}

async function fetchProfileRow(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    throw new Error(`Profil bilgisi okunamadı: ${error.message}`);
  }
  return (data as ProfileRow) || null;
}

/* ============================ GİRİŞ YAP ============================ */

export async function signInSupabase(
  email: string,
  password: string
): Promise<{ user: AppUser; status: 'approved' | 'pending' }> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    let msg = error.message;
    if (msg === 'Invalid login credentials') {
      msg = 'E-posta veya şifre hatalı.';
    } else if (msg === 'Email not confirmed') {
      msg = 'E-posta adresiniz doğrulanmamış. Lütfen e-postanıza gelen bağlantıyı kullanın.';
    }
    throw new Error(msg);
  }

  const authUser = data.user;
  if (!authUser) {
    throw new Error('Giriş tamamlanamadı. Lütfen tekrar deneyin.');
  }

  // Rol / onay durumu profiles tablosundan okunur (sunucu tarafı gerçek veri).
  const profile = await fetchProfileRow(authUser.id);
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error('Kullanıcı profiliniz bulunamadı. Lütfen yöneticinizle iletişime geçin.');
  }
  if (profile.approval_status === 'rejected') {
    await supabase.auth.signOut();
    throw new Error('Kaydınız reddedilmiştir. Detaylı bilgi için yöneticinizle iletişime geçin.');
  }

  const user = profileRowToAppUser(profile, authUser.email || email);
  return { user, status: profile.approval_status === 'approved' ? 'approved' : 'pending' };
}

/* ============================ KAYIT OL ============================ */

export async function registerSupabase(payload: {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  avatar: string;
}): Promise<AppUser> {
  const email = payload.email.trim().toLowerCase();
  const fullName = payload.fullName.trim();

  if (payload.password.length < 6) {
    throw new Error('Şifre en az 6 karakter olmalıdır.');
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password: payload.password,
    options: {
      data: {
        full_name: fullName,
        role: payload.role,
        avatar: payload.avatar,
      },
    },
  });

  if (error) {
    const raw = (error.message || '').trim();
    const lower = raw.toLowerCase();
    const alreadyRegistered =
      lower.includes('already registered') || lower.includes('already exists');
    if (alreadyRegistered) {
      throw new Error('Bu e-posta ile zaten bir hesap var. Giriş yapmayı deneyin.');
    }
    // Veritabanı/trigger veya beklenmeyen hatalarda gerçek mesajı göster (körleştirme yok).
    throw new Error(
      raw
        ? `Kayıt oluşturulamadı: ${raw}`
        : 'Kayıt işlemi başarısız oldu. Lütfen tekrar deneyin.'
    );
  }

  // Aynı e-posta zaten varsa Supabase sıralama amaçlı boş "identities" döndürür.
  if (data.user && (data.user.identities ?? []).length === 0) {
    throw new Error('Bu e-posta ile zaten bir hesap var. Giriş yapmayı deneyin.');
  }

  // E-posta doğrulaması açıksa oturum oluşmaz.
  if (!data.user || !data.session) {
    throw new Error(
      'Kayıt alındı ancak e-posta doğrulaması gerekiyor. E-postanıza gelen bağlantı ile hesabınızı doğrulayın.'
    );
  }

  const uid = data.user.id;

  // Profil satırını doğrula: supabase_rls_setup.sql içindeki on_auth_user_sync
  // tetikleyicisi otomatik "pending" satır oluşturur. Yoksa kurulum eksik demektir.
  let profile: ProfileRow | null = null;
  try {
    profile = await fetchProfileRow(uid);
  } catch (err: any) {
    await supabase.auth.signOut();
    throw new Error(
      `Kayıt alındı ancak profil oluşturulamadı: ${err?.message || err}. ` +
        'supabase_rls_setup.sql dosyasının Supabase üzerinde çalıştırıldığından emin olun.'
    );
  }
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error(
      'Kayıt alındı ancak profil satırı oluşmadı. supabase_rls_setup.sql dosyasının Supabase üzerinde çalıştırıldığından emin olun.'
    );
  }

  // Kayıt sonrası herkes onay bekler (yönetici onayı akışı korunur).
  await bildirimGonder("onay", `${fullName} kayıt oldu, onay bekliyor`);
  return profileRowToAppUser(profile, email);
}

/* ==================== OTURUM GERİ YÜKLEME / ÇIKIŞ ==================== */

export async function restoreSession(): Promise<AppUser | null> {
  const { data } = await supabase.auth.getSession();
  const session = data?.session;
  if (!session?.user) return null;

  // Profil okunamadıysa (ör. geçici ağ hatası) HATA FIRLATILIR; çağıran taraf
  // yerel durumu koruyabilir. Oturum hiç yoksa veya profil satırı yoksa null döner.
  const profile = await fetchProfileRow(session.user.id);
  if (!profile) {
    // Auth kaydı var ama profili yok → geçersiz oturum, kapat.
    await supabase.auth.signOut();
    return null;
  }
  // Reddedilen kullanıcı da bu ekranda "reddedildi" durumunu görür (giriş ekranı
  // signInSupabase tarafında reddi hata olarak bildirir).
  return profileRowToAppUser(profile, session.user.email || '');
}

export async function signOutSupabase(): Promise<void> {
  await supabase.auth.signOut();
}

/* ==================== KENDİ PROFİLİM (ONAY BEKLEME / GÜNCELLEME) ==================== */

export async function refreshOwnProfile(uid: string, fallbackEmail?: string): Promise<AppUser | null> {
  const profile = await fetchProfileRow(uid);
  if (!profile) return null;
  return profileRowToAppUser(profile, fallbackEmail);
}

export async function saveOwnProfileFields(
  uid: string,
  fields: { full_name?: string; avatar?: string; theme?: UserTheme }
): Promise<void> {
  // Profil tablosuna doğrudan yazma yalnızca admin'dir. Kendi tercihler
  // (ad / avatar / tema) salt okunur RPC üzerinden, onaylı oturumla güncellenir.
  void uid;
  const { error } = await supabase.rpc('ewatt_update_own_profile_prefs', {
    p_full_name: fields.full_name ?? null,
    p_avatar: fields.avatar ?? null,
    p_theme: fields.theme ?? null,
  });
  if (error) {
    throw new Error(`Profil güncellenemedi: ${error.message}`);
  }
}

export async function changeOwnPassword(newPassword: string): Promise<void> {
  if (newPassword.length < 6) {
    throw new Error('Şifre en az 6 karakter olmalıdır.');
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(`Şifre güncellenemedi: ${error.message}`);
  }
}

/* ==================== ŞİFREMİ UNUTTUM / RECOVERY ==================== */

/**
 * Supabase Auth'a şifre sıfırlama e-postası gönderir. success mesajı her durumda
 * aynıdır; hesabın varlığı e-posta üzerinden doğrulanır (user enumeration yok).
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    throw new Error('Lütfen e-posta adresinizi girin.');
  }

  const { error } = await supabase.auth.resetPasswordForEmail(normalized, {
    redirectTo: window.location.origin,
  });
  if (error) {
    throw new Error(`Sıfırlama bağlantısı gönderilemedi: ${error.message}`);
  }
}

/**
 * E-postadaki kurtarma bağlantısıyla gelen oturum üzerinden yeni şifreyi kaydeder.
 * Supabase `PASSWORD_RECOVERY` olayında geçici oturum zaten açıktır; updateUser
 * sonrası profil yeniden okunur ve uygulama oturumu doğrudan açılır.
 */
export async function completePasswordRecovery(
  newPassword: string
): Promise<{ user: AppUser; status: 'approved' | 'pending' }> {
  if (newPassword.length < 6) {
    throw new Error('Yeni şifre en az 6 karakter olmalıdır.');
  }

  const { error: guncellemeHata } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (guncellemeHata) {
    throw new Error(`Şifre güncellenemedi: ${guncellemeHata.message}`);
  }

  const { data, error: kullaniciHata } = await supabase.auth.getUser();
  if (kullaniciHata || !data.user) {
    throw new Error(
      'Şifre güncellendi ancak oturum doğrulanamadı. Lütfen giriş ekranından giriş yapın.'
    );
  }

  const authUser = data.user;
  const profile = await fetchProfileRow(authUser.id);
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error(
      'Kullanıcı profiliniz bulunamadı. Lütfen yöneticinizle iletişime geçin.'
    );
  }
  if (profile.approval_status === 'rejected') {
    await supabase.auth.signOut();
    throw new Error('Kaydınız reddedilmiştir. Lütfen yöneticinizle iletişime geçin.');
  }

  return {
    user: profileRowToAppUser(profile, authUser.email || ''),
    status: profile.approval_status === 'approved' ? 'approved' : 'pending',
  };
}

/* ==================== YÖNETİCİ İŞLEMLERİ (profiles) ==================== */

export async function fetchAllUsersSupabase(): Promise<AppUser[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) {
    throw new Error(`Kullanıcı listesi yüklenemedi: ${error.message}`);
  }
  return (data || []).map((row: ProfileRow) => profileRowToAppUser(row));
}

export async function approveUserSupabase(uid: string): Promise<AppUser> {
  const { data: oldProfile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  const { data, error } = await supabase
    .from('profiles')
    .update({
      approval_status: 'approved',
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', uid)
    .select()
    .maybeSingle();
  if (error) {
    throw new Error(`Onaylama başarısız: ${error.message}`);
  }
  if (!data) {
    throw new Error('Kullanıcı bulunamadı veya onaylama yetkiniz yok.');
  }
  await logAction('approve', 'profiles', String(uid), oldProfile as Record<string, unknown> | null, data as Record<string, unknown>);
  return profileRowToAppUser(data as ProfileRow);
}

export async function rejectUserSupabase(uid: string): Promise<AppUser> {
  const { data: oldProfile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  const { data, error } = await supabase
    .from('profiles')
    .update({
      approval_status: 'rejected',
      updated_at: new Date().toISOString(),
    })
    .eq('id', uid)
    .select()
    .maybeSingle();
  if (error) {
    throw new Error(`Reddetme başarısız: ${error.message}`);
  }
  if (!data) {
    throw new Error('Kullanıcı bulunamadı veya işlem yetkiniz yok.');
  }
  await logAction('reject', 'profiles', String(uid), oldProfile as Record<string, unknown> | null, data as Record<string, unknown>);
  return profileRowToAppUser(data as ProfileRow);
}

/**
 * Kullanıcıyı listeden kaldırır (profiles satırı silinir → artık giriş yapamaz).
 * NOT: Supabase Auth kaydı kalır; tamamen silmek isterseniz
 * Dashboard > Authentication > Users ekranından elle silinebilir.
 */
export async function deleteUserSupabase(uid: string): Promise<boolean> {
  const { data, error } = await supabase.from('profiles').delete().eq('id', uid).select();
  if (error) {
    throw new Error(`Kullanıcı silinemedi: ${error.message}`);
  }
  if (!data || data.length === 0) {
    throw new Error('Kullanıcı bulunamadı veya silme yetkiniz yok.');
  }
  await logAction('delete', 'profiles', String(uid), data[0] as Record<string, unknown>, null);
  return true;
}

/** Yönetici: kullanıcının görevini değiştirir (dizgi atölyesi dahil). */
export async function updateUserRoleSupabase(uid: string, role: UserRole): Promise<AppUser> {
  const { data: oldProfile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  const { data, error } = await supabase
    .from('profiles')
    .update({ role, updated_at: new Date().toISOString() })
    .eq('id', uid)
    .select()
    .maybeSingle();
  if (error) {
    throw new Error(`Görev güncellenemedi: ${error.message}`);
  }
  if (!data) {
    throw new Error('Kullanıcı bulunamadı veya görev değiştirme yetkiniz yok.');
  }
  await logAction('update', 'profiles', String(uid), oldProfile as Record<string, unknown> | null, data as Record<string, unknown>);
  return profileRowToAppUser(data as ProfileRow);
}
