import React, { useState } from 'react';
import { UserRole, AppUser } from '../types';
import { signInSupabase, registerSupabase } from '../authSupabase';
import { validateAvatarFile } from '../lib/avatar';
import { UserAvatar } from './UserAvatar';
import { BrandLogo } from './BrandLogo';
import { 
  User, 
  Mail, 
  Lock, 
  Briefcase, 
  Camera, 
  ArrowRight, 
  ShieldCheck, 
  LogIn, 
  UserPlus,
  Wrench,
  Check,
  Sparkles
} from 'lucide-react';

interface AuthScreenProps {
  onAuthSuccess: (user: AppUser, status: 'approved' | 'pending') => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  
  // Register Fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('Montaj Ekibi');
  // Yalnızca kullanıcının kendi yüklediği fotoğraf kullanılır; varsayılan hazır görsel yoktur.
  const [avatar, setAvatar] = useState<string>('');

  // Login Fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // File upload for avatar
  const handleAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Aynı dosya tekrar seçilebilsin diye input sıfırlanır.
    e.target.value = '';
    if (!file) return;

    const validationError = validateAvatarFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatar(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || !email.trim() || !password.trim()) {
      setError('Lütfen tüm zorunlu alanları doldurun.');
      return;
    }

    // Supabase Auth minimum 6 karakter şifre ister.
    if (password.trim().length < 6) {
      setError('Şifre en az 6 karakter olmalıdır.');
      return;
    }

    try {
      setIsLoading(true);
      // Supabase Auth'a kayıt; profil satırı veritabanındaki tetikleyici ile
      // otomatik "pending" olarak oluşturulur. Rol/onay sunucu tarafında belirlenir.
      const user = await registerSupabase({
        fullName: fullName.trim(),
        email: email.trim(),
        password: password.trim(),
        role,
        avatar,
      });

      // Kayıt sonrası herkes yönetici onayı bekler (onAuthSuccess akışı korunur).
      onAuthSuccess(user, 'pending');
    } catch (err: any) {
      setError(err?.message || 'Kayıt işlemi başarısız oldu.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!loginEmail.trim() || !loginPassword.trim()) {
      setError('Lütfen e-posta ve şifrenizi girin.');
      return;
    }

    try {
      setIsLoading(true);
      // Supabase Auth ile giriş; rol/onay durumu profiles tablosundan okunur.
      // Reddedilen kullanıcı ve hatalı bilgiler buradan hata olarak döner.
      const res = await signInSupabase(loginEmail.trim(), loginPassword.trim());
      const finalStatus: 'approved' | 'pending' =
        res.status === 'approved' ? 'approved' : 'pending';
      onAuthSuccess(res.user, finalStatus);
    } catch (err: any) {
      setError(err?.message || 'Giriş yapılamadı. Lütfen bilgilerinizi kontrol edin.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B132B] flex flex-col justify-center items-center p-4 sm:p-6 relative overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[550px] h-[550px] bg-gradient-to-tr from-[#2D9CDB]/15 to-[#2ED9A0]/15 rounded-full blur-3xl pointer-events-none"></div>

      {/* Main Login/Register Card with glowing border (neon-glow-card) */}
      <div className="w-full max-w-md neon-glow-card rounded-3xl overflow-hidden relative z-10 transition-all">
        {/* Brand Header with neon frame & pulsing wave rings */}
        <div className="bg-[#0e1b33] p-6 sm:p-7 text-center relative border-b border-[#2D9CDB]/30 overflow-visible">
          {/* Logo - Giriş ekranı ortada büyük, dikdörtgen orijinal logo, etrafında beyaz boşluk, object-contain, ışıksız */}
          <div className="flex justify-center mb-3 pt-2 pb-2">
            <div className="logo-pulse-ring bg-white p-3.5 sm:p-4 rounded-2xl shadow-lg relative inline-flex items-center justify-center">
              <img
                src="/logo.png"
                alt="EWatt Teknik Servis Logo"
                className="h-28 sm:h-36 w-auto object-contain shrink-0"
              />
            </div>
          </div>
          <p className="text-xs text-[#2ED9A0] font-bold tracking-wide mt-2 flex items-center justify-center gap-1.5 relative z-10">
            <Sparkles className="w-3.5 h-3.5 text-[#2D9CDB] animate-pulse" />
            <span>EWatt Teknik Servis & Montaj Portalı</span>
          </p>
        </div>

        {/* Tab Switcher: Giriş Yap / Kayıt Ol */}
        <div className="flex border-b border-[#2D9CDB]/20 bg-[#0d182e] p-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-3 text-center text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
              mode === 'login'
                ? 'bg-[#1a3158] text-[#2ED9A0] shadow-md border border-[#2ED9A0]/50'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <LogIn className="w-4 h-4 text-[#2D9CDB]" />
            <span>Giriş Yap</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`flex-1 py-3 text-center text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer ${
              mode === 'register'
                ? 'bg-[#1a3158] text-[#2ED9A0] shadow-md border border-[#2ED9A0]/50'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <UserPlus className="w-4 h-4 text-[#2ED9A0]" />
            <span>Yeni Kayıt Ol</span>
          </button>
        </div>

        {/* Error message */}
        {error && (
          <div className="m-5 mb-0 p-3.5 bg-red-950/80 border border-red-500/60 text-red-200 text-xs sm:text-sm font-bold rounded-xl">
            {error}
          </div>
        )}

        {/* FORM CONTENT */}
        <div className="p-6 sm:p-7">
          {mode === 'login' ? (
            /* ================= GİRİŞ EKRANI ================= */
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-[#2D9CDB]" />
                  E-posta Adresi
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="ornek@ewatt.com"
                  className="w-full px-4 py-3 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-[#2ED9A0]" />
                  Şifre
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 active:scale-[0.99] text-[#0B132B] font-black text-sm sm:text-base rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 mt-3"
              >
                <span>{isLoading ? 'Giriş Yapılıyor...' : 'Giriş Yap'}</span>
                <ArrowRight className="w-5 h-5 stroke-[2.5]" />
              </button>
            </form>
          ) : (
            /* ================= KAYIT OLMA EKRANI ================= */
            <form onSubmit={handleRegister} className="space-y-4">
              {/* Profil Fotoğrafı */}
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-2 text-center">
                  Profil Fotoğrafı Seç / Yükle
                </label>
                <div className="flex flex-col items-center gap-3">
                  <label className="relative group cursor-pointer" title="Fotoğraf Yükle">
                    <UserAvatar
                      avatar={avatar}
                      name={fullName}
                      email={email}
                      className="w-20 h-20 rounded-full border-2 border-[#2ED9A0] shadow-md"
                      textClassName="text-2xl"
                    />
                    <span className="absolute bottom-0 right-0 w-7 h-7 bg-[#2D9CDB] hover:bg-[#2ED9A0] text-[#0B132B] rounded-full flex items-center justify-center shadow-md transition-transform group-hover:scale-110">
                      <Camera className="w-3.5 h-3.5 stroke-[2.5]" />
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarFile}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[10px] text-gray-500">
                    JPG, PNG veya WEBP · en fazla 2 MB
                  </span>
                </div>
              </div>

              {/* Ad Soyad */}
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-[#2D9CDB]" />
                  Ad Soyad <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Örn: Mehmet Can"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-medium"
                />
              </div>

              {/* E-posta */}
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-[#2D9CDB]" />
                  E-posta Adresi <span className="text-red-400">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ornek@ewatt.com"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-medium"
                />
              </div>

              {/* Şifre */}
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-[#2ED9A0]" />
                  Şifre Belirleyin <span className="text-red-400">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-medium"
                />
              </div>

              {/* Görevi */}
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-[#2D9CDB]" />
                  Görevi <span className="text-red-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole('Montaj Ekibi')}
                    className={`p-3 rounded-xl text-left border transition-all cursor-pointer ${
                      role === 'Montaj Ekibi'
                        ? 'border-[#2ED9A0] bg-[#1a3158] text-[#2ED9A0]'
                        : 'border-gray-700 bg-[#0e1b33] text-gray-300 hover:bg-[#13233F]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-xs">
                      <span className="flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5" />
                        Montaj Ekibi
                      </span>
                      {role === 'Montaj Ekibi' && <Check className="w-4 h-4 stroke-[3]" />}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRole('Müdür')}
                    className={`p-3 rounded-xl text-left border transition-all cursor-pointer ${
                      role === 'Müdür' || role === 'Yönetici'
                        ? 'border-[#2D9CDB] bg-[#1a3158] text-[#2D9CDB]'
                        : 'border-gray-700 bg-[#0e1b33] text-gray-300 hover:bg-[#13233F]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-xs">
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Müdür / Yönetici
                      </span>
                      {(role === 'Müdür' || role === 'Yönetici') && <Check className="w-4 h-4 stroke-[3]" />}
                    </div>
                  </button>
                </div>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 active:scale-[0.99] text-[#0B132B] font-black text-sm sm:text-base rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 mt-2"
              >
                <span>{isLoading ? 'Hesap Oluşturuluyor...' : 'Kayıt Ol'}</span>
                <ArrowRight className="w-5 h-5 stroke-[2.5]" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
