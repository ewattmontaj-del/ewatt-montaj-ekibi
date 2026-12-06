import React, { useState, useEffect } from 'react';
import { AppUser, UserRole } from '../types';
import { supabase } from '../supabaseClient';
import {
  fetchAllUsersSupabase,
  approveUserSupabase,
  rejectUserSupabase,
  deleteUserSupabase,
  updateUserRoleSupabase,
} from '../authSupabase';
import { isPermanentAdminEmail, normalizeRole, ROLE_OPTIONS, roleLabel } from '../lib/roles';
import { notifyApp } from '../lib/appNotifications';
import { formatTimeTR } from '../utils/dateFormat';
import { UserAvatar } from './UserAvatar';
import {
  ShieldCheck,
  UserCheck,
  UserX,
  Clock,
  Trash2,
  Mail,
  Briefcase,
  RefreshCw,
  CheckCircle2,
  Users,
  Lock,
  Unlock,
  KeyRound,
} from 'lucide-react';

interface ApprovalManagementProps {
  currentUser: AppUser;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onPendingCountChange?: (count: number) => void;
  /** Sekme aktifken true; başka sekmeye geçince kilit kapanır. */
  isActive?: boolean;
}

const LOCK_STORAGE_KEY = 'ewatt_approval_lock_sha256_v1';
const SESSION_UNLOCK_KEY = 'ewatt_approval_lock_unlocked_v1';
const PIN_SETTING_KEY = 'approval_management_pin';

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const ApprovalManagement: React.FC<ApprovalManagementProps> = ({
  currentUser,
  onShowToast,
  onPendingCountChange,
  isActive = true,
}) => {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedTime, setLastCheckedTime] = useState<string>(() => formatTimeTR());
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);

  const [savedHash, setSavedHash] = useState<string | null>(null);
  const [hashLoading, setHashLoading] = useState<boolean>(true);
  // Sayfa yenilenince kilit tekrar kapalı başlar.
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [lockPassword, setLockPassword] = useState('');
  const [lockPassword2, setLockPassword2] = useState('');
  const [lockError, setLockError] = useState<string | null>(null);
  const [lockBusy, setLockBusy] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const isManager =
    currentUser.role === 'Müdür' ||
    currentUser.role === 'Yönetici' ||
    currentUser.role === 'admin' ||
    currentUser.isFounder;

  useEffect(() => {
    if (!isActive) {
      setIsUnlocked(false);
      setChangingPassword(false);
      setLockPassword('');
      setLockPassword2('');
      setLockError(null);
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    }
  }, [isActive]);

  useEffect(() => {
    let cancelled = false;
    const loadHash = async () => {
      setHashLoading(true);
      try {
        const { data, error } = await supabase
          .from('app_security_settings')
          .select('password_hash')
          .eq('setting_key', PIN_SETTING_KEY)
          .maybeSingle();
        if (cancelled) return;
        if (error) throw error;
        let hash = (data?.password_hash as string | undefined) || null;

        // Legacy local hash'i DB'ye taşı (DB boşsa).
        if (!hash) {
          const legacy = localStorage.getItem(LOCK_STORAGE_KEY);
          if (legacy) {
            const { error: upsertErr } = await supabase.from('app_security_settings').upsert({
              setting_key: PIN_SETTING_KEY,
              password_hash: legacy,
              updated_by: currentUser.id,
              updated_at: new Date().toISOString(),
            }, { onConflict: 'setting_key' });
            if (upsertErr) throw upsertErr;
            hash = legacy;
          }
        }
        if (hash) localStorage.removeItem(LOCK_STORAGE_KEY);
        setSavedHash(hash);
      } catch (err: any) {
        if (!cancelled) {
          console.error(err);
          setSavedHash(localStorage.getItem(LOCK_STORAGE_KEY));
          setLockError(err?.message || 'Erişim şifresi ayarı okunamadı.');
        }
      } finally {
        if (!cancelled) setHashLoading(false);
      }
    };
    void loadHash();
    return () => { cancelled = true; };
  }, [currentUser.id]);

  const lockNow = () => {
    setIsUnlocked(false);
    setChangingPassword(false);
    setLockPassword('');
    setLockPassword2('');
    setLockError(null);
    sessionStorage.removeItem(SESSION_UNLOCK_KEY);
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockError(null);
    if (!savedHash) {
      if (lockPassword.length < 6) { setLockError('Şifre en az 6 karakter olmalıdır.'); return; }
      if (lockPassword !== lockPassword2) { setLockError('Şifreler eşleşmiyor.'); return; }
      setLockBusy(true);
      try {
        const hash = await sha256Hex(lockPassword);
        const { error } = await supabase.from('app_security_settings').upsert({
          setting_key: PIN_SETTING_KEY,
          password_hash: hash,
          updated_by: currentUser.id,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'setting_key' });
        if (error) throw error;
        localStorage.removeItem(LOCK_STORAGE_KEY);
        setSavedHash(hash);
        setIsUnlocked(true);
        sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
        setLockPassword(''); setLockPassword2('');
        onShowToast('Onay yönetimi erişim şifresi oluşturuldu.', 'success');
      } catch (err: any) { setLockError(err?.message || 'Şifre oluşturulamadı.'); }
      finally { setLockBusy(false); }
      return;
    }
    setLockBusy(true);
    try {
      const hash = await sha256Hex(lockPassword);
      if (hash !== savedHash) { setLockError('Hatalı şifre.'); return; }
      setIsUnlocked(true);
      sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
      setLockPassword(''); setLockError(null);
    } catch { setLockError('Doğrulama yapılamadı.'); }
    finally { setLockBusy(false); }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockError(null);
    if (lockPassword.length < 6) { setLockError('Yeni şifre en az 6 karakter olmalıdır.'); return; }
    if (lockPassword !== lockPassword2) { setLockError('Şifreler eşleşmiyor.'); return; }
    setLockBusy(true);
    try {
      const hash = await sha256Hex(lockPassword);
      const { error } = await supabase.from('app_security_settings').upsert({
        setting_key: PIN_SETTING_KEY,
        password_hash: hash,
        updated_by: currentUser.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'setting_key' });
      if (error) throw error;
      localStorage.removeItem(LOCK_STORAGE_KEY);
      setSavedHash(hash);
      setChangingPassword(false);
      setLockPassword(''); setLockPassword2('');
      onShowToast('Erişim şifresi güncellendi.', 'success');
    } catch (err: any) { setLockError(err?.message || 'Şifre güncellenemedi.'); }
    finally { setLockBusy(false); }
  };

  const loadUsers = async (silent = false) => {
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const data = await fetchAllUsersSupabase();
      setUsers(data);
      setLastCheckedTime(formatTimeTR());
      const pendingCount = data.filter((u) => u.approvalStatus === 'pending').length;
      if (onPendingCountChange) onPendingCountChange(pendingCount);
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Kullanıcı listesi yüklenemedi.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isUnlocked) return;
    loadUsers();
    const interval = setInterval(() => loadUsers(true), 3000);
    return () => clearInterval(interval);
  }, [isUnlocked]);

  const handleApprove = async (user: AppUser) => {
    if (!isManager) {
      onShowToast('Sadece Müdür veya Yönetici onay verebilir.', 'error');
      return;
    }
    setActionInProgress(user.id);
    try {
      const updated = await approveUserSupabase(user.id);
      setUsers((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
      // Onay sonrası rozet anında bir azalsın; ardından gerçek sayıyla senkronize et.
      onPendingCountChange?.(
        Math.max(0, users.filter((u) => u.approvalStatus === 'pending').length - 1)
      );
      onShowToast(`${user.fullName} (${roleLabel(user.role)}) onaylandı, artık giriş yapabilir.`, 'success');
      notifyApp({
        type: 'status',
        title: 'Kullanıcı onaylandı',
        body: user.fullName,
        actor: currentUser.fullName || currentUser.email,
      });
      loadUsers(true);
    } catch (err: any) {
      onShowToast(err?.message || 'Onaylama işlemi başarısız', 'error');
    } finally {
      setActionInProgress(null);
    }
  };

  const handleReject = async (user: AppUser) => {
    if (!isManager) {
      onShowToast('Sadece Müdür veya Yönetici işlem yapabilir.', 'error');
      return;
    }
    if (!window.confirm(`${user.fullName} kullanıcısının kaydını reddetmek istediğinize emin misiniz?`)) {
      return;
    }
    setActionInProgress(user.id);
    try {
      const updated = await rejectUserSupabase(user.id);
      setUsers((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
      onPendingCountChange?.(
        Math.max(0, users.filter((u) => u.approvalStatus === 'pending').length - 1)
      );
      onShowToast(`${user.fullName} başvurusu reddedildi.`, 'info');
      notifyApp({
        type: 'status',
        title: 'Kullanıcı reddedildi',
        body: user.fullName,
        actor: currentUser.fullName || currentUser.email,
      });
      loadUsers(true);
    } catch (err: any) {
      onShowToast(err?.message || 'Reddetme işlemi başarısız', 'error');
    } finally {
      setActionInProgress(null);
    }
  };

  // NOT: Kullanıcı e-postası Supabase Auth tarafında tutulur ve tarayıcıdan
  // (anonim anahtarla) değiştirilemez. E-posta değişikliği gerekiyorsa
  // Supabase Dashboard > Authentication > Users ekranından yapılmalıdır.

  const handleDelete = async (user: AppUser) => {
    if (!isManager) return;
    if (isPermanentAdminEmail(user.email)) {
      onShowToast('Kalıcı yönetici hesabı silinemez.', 'error');
      return;
    }
    if (!window.confirm('Emin misin? Bu işlem geri alınamaz')) {
      return;
    }
    try {
      await deleteUserSupabase(user.id);
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      if (user.approvalStatus === 'pending') {
        onPendingCountChange?.(
          Math.max(0, users.filter((u) => u.approvalStatus === 'pending').length - 1)
        );
      }
      onShowToast(`${user.fullName} listeden kaldırıldı ve bir daha giriş yapamaz.`, 'info');
      loadUsers(true);
    } catch (err: any) {
      onShowToast(err?.message || 'Silinemedi', 'error');
    }
  };

  const handleRoleChange = async (target: AppUser, role: UserRole) => {
    if (!isManager) {
      onShowToast('Sadece Müdür veya Yönetici görev değiştirebilir.', 'error');
      return;
    }
    if (isPermanentAdminEmail(target.email)) {
      onShowToast('Kalıcı yönetici hesabının görevi değiştirilemez.', 'error');
      return;
    }
    if (target.role === role) return;
    setActionInProgress(target.id);
    try {
      const updated = await updateUserRoleSupabase(target.id, role);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? updated : u)));
      onShowToast(`${updated.fullName} görevi ${roleLabel(role)} olarak güncellendi.`, 'success');
    } catch (err: any) {
      onShowToast(err?.message || 'Görev güncellenemedi.', 'error');
    } finally {
      setActionInProgress(null);
    }
  };

  const roleValueForSelect = (role?: string): UserRole => {
    const normalized = normalizeRole(role);
    if (normalized === 'smd') return 'smd';
    if (normalized === 'dip') return 'dip';
    if (normalized === 'dizgi' || normalized === 'dizgi atölyesi') return 'dizgi';
    if (normalized === 'montaj' || normalized === 'montaj ekibi') return 'Montaj Ekibi';
    return 'Müdür';
  };

  const pendingUsers = users.filter((u) => u.approvalStatus === 'pending');
  const approvedUsers = users.filter((u) => u.approvalStatus === 'approved');
  const rejectedUsers = users.filter((u) => u.approvalStatus === 'rejected');

  if (hashLoading) {
    return (
      <div className="max-w-md mx-auto py-10 px-2">
        <div className="neon-glow-card rounded-2xl p-6 sm:p-8 border border-slate-700/60 shadow-xl text-center text-sm text-gray-300">
          Güvenlik ayarı kontrol ediliyor...
        </div>
      </div>
    );
  }

  if (!isUnlocked || (changingPassword && isUnlocked)) {
    const creating = !savedHash;
    return (
      <div className="max-w-md mx-auto py-10 px-2">
        <div className="neon-glow-card rounded-2xl p-6 sm:p-8 border border-slate-700/60 shadow-xl">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-xl bg-[#2D9CDB]/15 border border-[#2D9CDB]/40 flex items-center justify-center">
              {creating ? <KeyRound className="w-5 h-5 text-[#2ED9A0]" /> : <Lock className="w-5 h-5 text-[#2ED9A0]" />}
            </div>
            <div>
              <h3 className="text-lg font-black text-white">
                {changingPassword ? 'Erişim Şifresini Değiştir' : creating ? 'Onay Yönetimi Erişim Şifresi Oluştur' : 'Güvenlik Doğrulaması'}
              </h3>
              <p className="text-xs text-gray-400">
                {changingPassword ? 'Yeni şifrenizi belirleyin.' : creating ? 'Bu sekmeyi korumak için bir erişim şifresi belirleyin.' : 'Devam etmek için erişim şifresini girin.'}
              </p>
            </div>
          </div>
          <form onSubmit={changingPassword ? handleChangePassword : handleUnlock} className="space-y-3">
            <input
              type="password"
              value={lockPassword}
              onChange={(e) => setLockPassword(e.target.value)}
              placeholder={changingPassword || creating ? 'Yeni şifre (en az 6 karakter)' : 'Erişim şifresi'}
              className="w-full px-4 py-3 rounded-xl border border-gray-700 bg-[#0e1b33] text-white text-base sm:text-sm focus:outline-hidden focus:border-[#2ED9A0]"
              autoFocus
            />
            {(creating || changingPassword) && (
              <input
                type="password"
                value={lockPassword2}
                onChange={(e) => setLockPassword2(e.target.value)}
                placeholder="Şifre tekrar"
                className="w-full px-4 py-3 rounded-xl border border-gray-700 bg-[#0e1b33] text-white text-base sm:text-sm focus:outline-hidden focus:border-[#2ED9A0]"
              />
            )}
            {lockError && <p className="text-xs font-semibold text-red-300">{lockError}</p>}
            <div className="flex gap-2">
              {changingPassword && (
                <button type="button" onClick={() => { setChangingPassword(false); setLockPassword(''); setLockPassword2(''); setLockError(null); }} className="flex-1 px-4 py-3 rounded-xl border border-gray-600 text-gray-200 text-sm font-bold cursor-pointer">Vazgeç</button>
              )}
              <button type="submit" disabled={lockBusy} className="flex-1 px-4 py-3 rounded-xl bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] text-[#0B132B] text-sm font-black cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2">
                <Unlock className="w-4 h-4" /> {lockBusy ? 'İşleniyor...' : changingPassword ? 'Şifreyi Güncelle' : creating ? 'Şifre Oluştur' : 'Giriş Yap'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12 text-slate-100">
      {/* Header with Neon Frame */}
      <div className="neon-glow-card rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2ED9A0]"></span>
            <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider">
              Yetkilendirme ve Üyelik Kontrolü
            </span>
          </div>
          <h2 className="text-2xl font-black text-white flex items-center gap-2">
            <span>ONAY BEKLEYENLER VE EKİP LİSTESİ</span>
          </h2>
          <p className="text-xs text-gray-400 mt-1 flex flex-wrap items-center gap-2">
            <span>Yeni kayıt olan montaj personelleri buradan onaylanır veya reddedilir.</span>
            <span className="hidden">
              <span className="text-gray-600">•</span>
              <span className="text-gray-300 font-medium">Son Kontrol: {lastCheckedTime}</span>
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => { setChangingPassword(true); setLockPassword(''); setLockPassword2(''); setLockError(null); }}
            className="px-3 py-2.5 rounded-xl border border-amber-400/40 bg-[#0e1b33] hover:bg-[#1a3158] text-xs font-bold text-amber-300 flex items-center gap-2 cursor-pointer transition-colors"
          >
            <KeyRound className="w-4 h-4" />
            <span>Şifreyi Değiştir</span>
          </button>
          <button
            onClick={lockNow}
            className="px-3 py-2.5 rounded-xl border border-red-400/40 bg-[#0e1b33] hover:bg-[#1a3158] text-xs font-bold text-red-300 flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Lock className="w-4 h-4" />
            <span>Şimdi Kilitle</span>
          </button>
          <button
            onClick={() => loadUsers(false)}
            className="px-4 py-2.5 rounded-xl border border-[#2D9CDB]/40 bg-[#0e1b33] hover:bg-[#1a3158] text-xs font-bold text-[#2ED9A0] flex items-center gap-2 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-4 h-4 text-[#2D9CDB] ${isLoading ? 'animate-spin' : ''}`} />
            <span>Yenile</span>
          </button>
        </div>
      </div>

      {/* Hata Mesajı Banner'ı */}
      {error && (
        <div
          style={{ display: /supabase/i.test(error || '') ? 'none' : undefined }}
          className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-sm flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            onClick={() => loadUsers(false)}
            className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* KPI Stats (All with neon-glow-card) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="neon-glow-card rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-xs font-bold text-amber-400 uppercase tracking-wider block">
              ONAY BEKLEYENLER
            </span>
            <div className="text-3xl font-black text-amber-300 mt-1">{pendingUsers.length}</div>
            <span className="text-[11px] text-gray-400 font-medium">İçeri giremeyen personel</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-400 flex items-center justify-center font-bold">
            <Clock className="w-6 h-6 animate-pulse" />
          </div>
        </div>

        <div className="neon-glow-card rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider block">
              ONAYLI EKİP ÜYELERİ
            </span>
            <div className="text-3xl font-black text-white mt-1">{approvedUsers.length}</div>
            <span className="text-[11px] text-gray-400 font-medium">Aktif çalışan kullanıcılar</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-950/60 border border-[#2ED9A0]/40 text-[#2ED9A0] flex items-center justify-center font-bold">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        <div className="neon-glow-card rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
              REDDEDİLENLER
            </span>
            <div className="text-3xl font-black text-gray-300 mt-1">{rejectedUsers.length}</div>
            <span className="text-[11px] text-gray-500 font-medium">Girişi engellenen kayıtlar</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-gray-900 border border-gray-700 text-gray-400 flex items-center justify-center font-bold">
            <UserX className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* SECTION 1: ONAY BEKLEYEN KULLANICILAR */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-amber-400" />
          <h3 className="text-lg font-black text-white">
            ONAY BEKLEYEN BAŞVURULAR ({pendingUsers.length})
          </h3>
        </div>

        {pendingUsers.length === 0 ? (
          <div className="neon-glow-card rounded-2xl p-8 border border-gray-800 text-center">
            <CheckCircle2 className="w-10 h-10 text-[#2ED9A0] mx-auto mb-2" />
            <h4 className="font-bold text-white text-base">Onay bekleyen başvuru yok</h4>
            <p className="text-xs text-gray-400 mt-1">
              Yeni personel kayıt olduğunda bildirimle birlikte burada görüntülenecektir.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingUsers.map((user) => (
              <div
                key={user.id}
                className="neon-glow-card rounded-2xl border-2 border-amber-400 p-5 shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-4 animate-in fade-in"
              >
                {/* User Info */}
                <div className="flex items-start sm:items-center gap-4">
                  <UserAvatar
                    avatar={user.avatar}
                    name={user.fullName}
                    email={user.email}
                    className="w-14 h-14 rounded-full border-2 border-amber-400 shadow-md shrink-0"
                    textClassName="text-lg"
                  />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-md bg-amber-500 text-[#0B132B] font-black text-[11px] tracking-wide uppercase">
                        YENİ KAYIT VAR - ONAY BEKLİYOR
                      </span>
                    </div>
                    <h4 className="text-lg font-black text-white">
                      {user.fullName}
                    </h4>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-gray-300">
                      <span className="flex items-center gap-1 font-medium">
                        <Mail className="w-3.5 h-3.5 text-[#2D9CDB]" />
                        {user.email}
                      </span>
                      <span>•</span>
                      <span className="flex items-center gap-1 font-bold text-white">
                        <Briefcase className="w-3.5 h-3.5 text-[#2ED9A0]" />
                        Talep Edilen Görev: <strong className="text-[#2ED9A0]">{roleLabel(user.role)}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Manager Action Buttons */}
                {isManager && (
                  <div className="flex items-center gap-2.5 self-end md:self-center shrink-0">
                    <button
                      onClick={() => handleReject(user)}
                      disabled={actionInProgress === user.id}
                      className="px-4 py-2.5 rounded-xl border border-red-500/40 bg-red-950/30 text-red-300 hover:bg-red-900/50 font-bold text-xs sm:text-sm transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <UserX className="w-4 h-4" />
                      <span>REDDET</span>
                    </button>

                    <button
                      onClick={() => handleApprove(user)}
                      disabled={actionInProgress === user.id}
                      className="px-6 py-2.5 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 text-[#0B132B] font-black text-xs sm:text-sm rounded-xl shadow-lg transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <UserCheck className="w-4 h-4 stroke-[3]" />
                      <span>ONAYLA (GİRİŞE İZİN VER)</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 2: ONAYLI KULLANICILAR */}
      <div className="space-y-3 pt-4">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-[#2ED9A0]" />
          <h3 className="text-lg font-black text-white">
            ONAYLI EKİP LİSTESİ ({approvedUsers.length})
          </h3>
        </div>

        <div className="neon-glow-card rounded-2xl overflow-hidden divide-y divide-gray-800/80 shadow-xl">
          {approvedUsers.map((user) => (
            <div
              key={user.id}
              className="p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-[#1a3158]/50 transition-colors"
            >
              {/* Avatar + İsim + Etiket + E-posta (Üstte, taşmaz) */}
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <UserAvatar
                  avatar={user.avatar}
                  name={user.fullName}
                  email={user.email}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-full border-2 border-[#2ED9A0] shrink-0"
                  textClassName="text-sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <h5 className="font-bold text-sm text-white truncate max-w-[200px] sm:max-w-none">
                      {user.fullName}
                    </h5>
                    {(user.isFounder || isPermanentAdminEmail(user.email)) && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-black bg-[#2D9CDB] text-[#0B132B] shrink-0">
                        Kalıcı Yönetici
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-gray-400 mt-0.5">
                    <span className="text-[#2ED9A0] font-mono break-all sm:truncate max-w-full">{user.email}</span>
                    <span className="hidden sm:inline">•</span>
                    {isManager && !isPermanentAdminEmail(user.email) ? (
                      <select
                        aria-label={`${user.fullName} görevini değiştir`}
                        value={roleValueForSelect(user.role)}
                        onChange={(event) => void handleRoleChange(user, event.target.value as UserRole)}
                        disabled={actionInProgress === user.id}
                        className="max-w-full min-h-10 sm:min-h-0 rounded-lg border border-[#2D9CDB]/40 bg-[#0e1b33] px-2 py-1 text-base sm:text-[11px] font-bold text-[#2ED9A0] outline-none cursor-pointer disabled:opacity-50"
                      >
                        {ROLE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold text-gray-300 shrink-0">{roleLabel(user.role)}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Butonlar (Mobilde alt satırda, masaüstünde sağda) */}
              <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0 pt-2 sm:pt-0 border-t border-gray-800/40 sm:border-t-0 w-full sm:w-auto">
                {/* SİL BUTONU (Kırmızı - Bütün onaylı kişilerde) */}
                {isManager && !isPermanentAdminEmail(user.email) && (
                  <button
                    onClick={() => handleDelete(user)}
                    className="px-3 py-1.5 rounded-lg border border-red-500 bg-red-600 hover:bg-red-700 active:bg-red-800 text-xs font-black text-white flex items-center gap-1.5 transition-all cursor-pointer"
                    title="Kullanıcıyı Sil"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-white" />
                    <span>Sil</span>
                  </button>
                )}

                <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-950/40 text-[#2ED9A0] border border-[#2ED9A0]/40 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Onaylı</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
