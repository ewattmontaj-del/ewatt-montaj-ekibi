import React, { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { AppUser } from '../types';
import { saveOwnProfileFields, changeOwnPassword, refreshOwnProfile } from '../authSupabase';
import {
  requestPushPermission,
  getPushPermissionState,
  getPushPermissionStateAsync,
  enableNativePush,
  ANDROID_PUSH_SETTINGS_HINT,
  type PushPermissionState,
} from '../notifications';
import { isUploadedAvatar, validateAvatarFile } from '../lib/avatar';
import { UserAvatar } from './UserAvatar';
import { X, Camera, User, Mail, Briefcase, Lock, LogOut, Check, Save, Bell } from 'lucide-react';
import { isPermanentAdminEmail, roleLabel } from '../lib/roles';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: AppUser;
  onUserUpdated: (updatedUser: AppUser) => void;
  onLogout: () => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onUserUpdated,
  onLogout,
  onShowToast,
}) => {
  const [fullName, setFullName] = useState(user.fullName);
  // Eski kayıtlardaki hazır avatar adresleri (Unsplash vb.) fotoğraf sayılmaz;
  // bu durumda baş harf dairesi gösterilir ve kaydetme sırasında adres temizlenir.
  const [avatar, setAvatar] = useState(isUploadedAvatar(user.avatar) ? user.avatar : '');
  const [newPassword, setNewPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(getPushPermissionState());
  // İzin isteği başarısız olursa gerçek nedeni ekranda kalıcı göster (sessizce yutma).
  const [pushError, setPushError] = useState<string | null>(null);
  const [isEnablingPush, setIsEnablingPush] = useState(false);
  // Capacitor Android APK: Web Push ('serviceWorker' in navigator) yerine
  // OneSignal Cordova v5 native bildirimleri kullanılır.
  const isNative = Capacitor.isNativePlatform();

  // Modal her açıldığında güncel bildirim izin durumunu yansıt.
  // Native tarafta OneSignal.Notifications.getPermissionAsync() esastır.
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    setPushPermission(getPushPermissionState());
    void getPushPermissionStateAsync().then((state) => {
      if (alive) setPushPermission(state);
    });
    return () => {
      alive = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Aynı dosya tekrar seçilebilsin diye input sıfırlanır.
    e.target.value = '';
    if (!file) return;

    const validationError = validateAvatarFile(file);
    if (validationError) {
      onShowToast(validationError, 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatar(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      onShowToast('Ad Soyad boş bırakılamaz', 'error');
      return;
    }
    const trimmedPassword = newPassword.trim();
    // Supabase Auth minimum 6 karakter şifre ister.
    if (trimmedPassword && trimmedPassword.length < 6) {
      onShowToast('Yeni şifre en az 6 karakter olmalıdır.', 'error');
      return;
    }

    try {
      setIsSaving(true);
      // 1) Ad Soyad + avatar → Supabase "profiles" tablosu
      //    (rol / onay durumu bu ekrandan değiştirilemez; e-posta Supabase Auth'ta tutulur)
      await saveOwnProfileFields(user.id, {
        full_name: fullName.trim(),
        avatar,
      });

      // 2) Şifre (girildiyse) → Supabase Auth
      if (trimmedPassword) {
        await changeOwnPassword(trimmedPassword);
      }

      // 3) Güncel profili geri oku, uygulamaya bildir
      const updated = await refreshOwnProfile(user.id, user.email);
      if (!updated) {
        throw new Error('Güncellenmiş profil bilgisi okunamadı.');
      }
      onUserUpdated(updated);
      onShowToast(
        trimmedPassword ? 'Profil ve şifre başarıyla güncellendi' : 'Profil başarıyla güncellendi',
        'success'
      );
      setNewPassword('');
      onClose();
    } catch (err: any) {
      onShowToast(err?.message || 'Güncelleme yapılamadı', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEnablePush = async () => {
    if (isEnablingPush) return;
    setPushError(null);
    setIsEnablingPush(true);
    try {
      if (isNative) {
        // initialize tamamlanması beklenir → await requestPermission(true) →
        // izin false dönerse gerçek hata / ayar yönlendirmesi gösterilir.
        const result = await enableNativePush(user.id);
        setPushPermission(await getPushPermissionStateAsync());
        if (result.ok) {
          onShowToast('Telefon bildirimleri açıldı! Yeni siparişlerde sesli bildirim alacaksınız.', 'success');
          return;
        }
        const message = result.error || `Bildirim izni açılamadı. ${ANDROID_PUSH_SETTINGS_HINT}`;
        console.error('[EWATT] Telefon bildirim izni:', message);
        setPushError(message);
        onShowToast(message, 'error');
        return;
      }

      const result = await requestPushPermission();
      setPushPermission(await getPushPermissionStateAsync());
      if (result === null) {
        const message = 'Push bildirimleri yapılandırılmamış (OneSignal App ID eksik).';
        setPushError(message);
        onShowToast(message, 'error');
      } else if (result) {
        onShowToast('Bildirim izni verildi! Yeni siparişlerde haber alacaksınız.', 'success');
      } else {
        const message = 'Bildirim izni verilmedi. Tarayıcı/telefon ayarlarından izin verebilirsiniz.';
        setPushError(message);
        onShowToast(message, 'info');
      }
    } finally {
      setIsEnablingPush(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-black/70 backdrop-blur-xs overflow-y-auto">
      <div 
        className="neon-glow-card rounded-3xl max-w-md w-full shadow-2xl overflow-hidden my-4 sm:my-auto max-h-[calc(100dvh-2rem)] flex flex-col animate-in fade-in zoom-in-95 duration-200"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="bg-[#0e1b33] text-white px-6 py-5 flex items-center justify-between border-b border-[#2D9CDB]/20">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#2D9CDB] to-[#2ED9A0] flex items-center justify-center text-[#0B132B] font-bold">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Kullanıcı Profili</h3>
              <p className="text-xs text-[#2ED9A0]">Ad, fotoğraf ve şifrenizi yönetin</p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-4 bg-[#13233F] min-h-0 flex-1 overflow-y-auto">
          {/* Avatar Section */}
          <div className="flex flex-col items-center gap-3 pb-3 border-b border-gray-700/50">
            {/* Ana avatara tıklamak dosya seçiciyi açar. Hazır avatar seçeneği yoktur. */}
            <label className="relative group cursor-pointer" title="Fotoğraf Yükle">
              <UserAvatar
                avatar={avatar}
                name={fullName || user.fullName}
                email={user.email}
                className="w-24 h-24 rounded-full border-3 border-[#2ED9A0] shadow-md group-hover:scale-[1.02] transition-transform"
                textClassName="text-3xl"
              />
              <span className="absolute bottom-0 right-0 w-8 h-8 bg-[#2D9CDB] hover:bg-[#2ED9A0] text-[#0B132B] rounded-full flex items-center justify-center shadow-md transition-transform group-hover:scale-110">
                <Camera className="w-4 h-4 stroke-[2.5]" />
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={handleAvatarFile}
                className="hidden"
              />
            </label>
            <span className="text-[11px] text-gray-400">
              Fotoğrafı değiştirmek için üzerine tıklayın
            </span>
            <span className="text-[10px] text-gray-500">
              JPG, PNG veya WEBP · en fazla 2 MB
            </span>
          </div>

          {/* Ad Soyad */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <User className="w-4 h-4 text-[#2D9CDB]" />
              Ad Soyad
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-4 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-base sm:text-sm font-semibold"
            />
          </div>

          {/* 3. E-POSTA - Supabase Auth'ta tutulur, buradan değiştirilemez */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#2ED9A0]" />
                <span>E-posta Adresi</span>
              </span>
              <span className="text-[11px] text-gray-400 font-bold">(Değiştirilemez)</span>
            </label>
            <input
              type="email"
              readOnly
              value={user.email}
              placeholder="ornek@ewatt.com"
              className="w-full px-4 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-gray-700 text-gray-400 bg-[#0e1b33] cursor-not-allowed text-base sm:text-sm font-semibold opacity-70"
            />
            <p className="text-[11px] text-gray-400 mt-1">
              E-posta adresiniz giriş hesabınıza bağlıdır. Değişiklik için yöneticinizle iletişime geçin.
            </p>
          </div>

          {/* Görevi */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Briefcase className="w-4 h-4 text-[#2D9CDB]" />
              Görevi
            </label>
            <div className="px-4 py-2.5 rounded-xl border border-gray-700 bg-[#0e1b33] flex items-center justify-between">
              <span className="font-bold text-white text-sm">{roleLabel(user.role)}</span>
              {(user.isFounder || isPermanentAdminEmail(user.email)) && (
                <span className="px-2 py-0.5 rounded text-[11px] font-black bg-[#2D9CDB] text-[#0B132B]">
                  Kalıcı Yönetici
                </span>
              )}
            </div>
          </div>

          {/* Yeni Şifre */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-gray-400" />
              Yeni Şifre (Değiştirmek istemiyorsanız boş bırakın)
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Yeni şifrenizi girin..."
              className="w-full px-4 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-base sm:text-sm font-medium"
            />
          </div>

          {/* Bildirimler (Android APK: OneSignal native v5 / Web: OneSignal Web Push) */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[#2ED9A0]" />
              Bildirimler
            </label>
            <div className="px-4 py-3 rounded-xl border border-gray-700 bg-[#0e1b33] space-y-2">
              <p className="text-[11px] text-gray-400 leading-relaxed">
                {isNative
                  ? 'Yeni sipariş ve üretim bildirimleri telefonunuza sesli ve titreşimli olarak gelsin.'
                  : 'Yeni sipariş eklendiğinde telefonunuza / bilgisayarınıza anlık bildirim gelsin.'}
              </p>
              {pushError && (
                <p
                  role="alert"
                  className="text-[11px] text-red-300 leading-relaxed font-semibold bg-red-950/40 border border-red-500/40 rounded-lg px-3 py-2"
                >
                  {pushError}
                </p>
              )}

              {pushPermission === 'granted' ? (
                <div className="flex items-center gap-2 text-[#2ED9A0] text-xs font-bold">
                  <Check className="w-4 h-4" />
                  <span>{isNative ? 'Telefon bildirimleri açık (sesli + titreşimli)' : 'Bildirimler açık'}</span>
                </div>
              ) : pushPermission === 'unconfigured' ? (
                <p className="text-[11px] text-amber-400 font-semibold">
                  Bildirim sistemi henüz yapılandırılmadı (OneSignal App ID eksik).
                </p>
              ) : isNative ? (
                <>
                  {pushPermission === 'denied' && (
                    <p className="text-[11px] text-amber-300 leading-relaxed">
                      Bildirim izni kapalı. Butona dokunarak izni açabilir veya {ANDROID_PUSH_SETTINGS_HINT.toLowerCase()}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleEnablePush}
                    disabled={isEnablingPush}
                    className="w-full py-2.5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-wait"
                  >
                    <Bell className="w-4 h-4" />
                    <span>{isEnablingPush ? 'İzin penceresi açılıyor...' : 'Telefon Bildirimlerini Aç'}</span>
                  </button>
                </>
              ) : pushPermission === 'unsupported' ? (
                <p className="text-[11px] text-amber-400 font-semibold">
                  Bu tarayıcı push bildirimlerini desteklemiyor.
                </p>
              ) : pushPermission === 'denied' ? (
                <p className="text-[11px] text-red-300 font-semibold">
                  Bildirim izni engellenmiş. Tarayıcı / site ayarlarından izin verebilirsiniz.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={handleEnablePush}
                  disabled={isEnablingPush}
                  className="w-full py-2.5 rounded-lg bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-wait"
                >
                  <Bell className="w-4 h-4" />
                  <span>{isEnablingPush ? 'İzin isteniyor...' : 'Bildirimlere İzin Ver'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-2 space-y-2.5">
            <button
              type="submit"
              disabled={isSaving}
              className="w-full py-3 min-h-11 sm:min-h-0 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 text-[#0B132B] font-black text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4 stroke-[2.5]" />
              <span>{isSaving ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="w-full py-2.5 bg-red-950/40 hover:bg-red-900/60 text-red-300 font-bold text-xs rounded-xl border border-red-500/40 transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Oturumu Kapat / Çıkış Yap</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
