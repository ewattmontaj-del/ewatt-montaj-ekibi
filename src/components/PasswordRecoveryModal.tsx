import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, Save } from 'lucide-react';
import { completePasswordRecovery } from '../authSupabase';
import { AppUser } from '../types';
import { CorporateTitle } from './BrandLogo';

interface Props {
  /** Şifre güncellenip oturum açıldığında App tarafından yönetilir. */
  onSuccess: (user: AppUser, status: 'approved' | 'pending') => void;
  /** Vazgeçilirse kurtarma ekranı ve geçici oturum kapatılır. */
  onCancel: () => void;
}

/**
 * E-postadaki sıfırlama bağlantısıyla gelen kullanıcının yeni şifresini
 * belirlediği güvenli pencere. Supabase kurtarma oturumu zaten açıktır.
 */
export const PasswordRecoveryModal: React.FC<Props> = ({ onSuccess, onCancel }) => {
  const [yeniSifre, setYeniSifre] = useState('');
  const [tekrar, setTekrar] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [yukleniyor, setYukleniyor] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHata(null);

    if (yeniSifre.length < 6) {
      setHata('Yeni şifre en az 6 karakter olmalıdır.');
      return;
    }
    if (yeniSifre !== tekrar) {
      setHata('Şifreler eşleşmiyor. Lütfen tekrar kontrol edin.');
      return;
    }

    try {
      setYukleniyor(true);
      const sonuc = await completePasswordRecovery(yeniSifre);
      onSuccess(sonuc.user, sonuc.status);
    } catch (err: any) {
      setHata(err?.message || 'Şifre güncellenemedi. Lütfen tekrar deneyin.');
    } finally {
      setYukleniyor(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] overflow-y-auto bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
      <div className="neon-glow-card w-full max-w-md rounded-3xl overflow-hidden relative shadow-2xl">
        <div className="bg-[#0e1b33] p-6 sm:p-7 text-center border-b border-[#2D9CDB]/30">
          <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-[#1a3158] text-[#2ED9A0] flex items-center justify-center border border-[#2ED9A0]/40">
            <KeyRound className="w-7 h-7" />
          </div>
          <CorporateTitle className="items-center text-center w-full" variant="auth" />
          <h1 className="mt-3 text-lg sm:text-xl font-black text-white">
            Yeni Şifrenizi Belirleyin
          </h1>
          <p className="mt-1.5 text-[11px] sm:text-xs text-gray-300 leading-relaxed">
            Güvenliğiniz için sıfırlama bağlantısını kullandınız. Yeni şifrenizi
            aşağıdan belirleyin; oturumunuz otomatik açılacak.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-7 space-y-4">
          {hata && (
            <div className="p-3.5 bg-red-950/80 border border-red-500/60 text-red-200 text-xs sm:text-sm font-bold rounded-xl">
              {hata}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-[#2ED9A0]" />
              Yeni Şifre <span className="text-gray-400 normal-case">(en az 6 karakter)</span>
            </label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={yeniSifre}
              onChange={(e) => setYeniSifre(e.target.value)}
              placeholder="••••••••"
              className="w-full px-4 py-3 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium transition-all"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#2D9CDB]" />
              Yeni Şifre Tekrar
            </label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={tekrar}
              onChange={(e) => setTekrar(e.target.value)}
              placeholder="••••••••"
              className="w-full px-4 py-3 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium transition-all"
            />
          </div>

          <button
            type="submit"
            disabled={yukleniyor}
            className="w-full py-3.5 bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 active:scale-[0.99] text-[#0B132B] font-black text-sm sm:text-base rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4 stroke-[2.5]" />
            <span>{yukleniyor ? 'Güncelleniyor...' : 'Şifreyi Güncelle ve Giriş Yap'}</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2.5 rounded-xl text-xs font-bold text-gray-300 hover:text-white hover:bg-[#0e1b33] transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Giriş Ekranına Dön
          </button>
        </form>
      </div>
    </div>
  );
};
