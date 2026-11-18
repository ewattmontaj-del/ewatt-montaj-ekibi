import React, { useEffect, useState } from 'react';
import { AppUser } from '../types';
import { refreshOwnProfile } from '../authSupabase';
import { BrandLogo } from './BrandLogo';
import { UserAvatar } from './UserAvatar';
import { Clock, ShieldAlert, LogOut, RefreshCw, XCircle } from 'lucide-react';

interface PendingApprovalScreenProps {
  user: AppUser;
  onApproved: (updatedUser: AppUser) => void;
  onLogout: () => void;
}

export const PendingApprovalScreen: React.FC<PendingApprovalScreenProps> = ({
  user,
  onApproved,
  onLogout,
}) => {
  const [currentUser, setLocalUser] = useState<AppUser>(user);
  const [isChecking, setIsChecking] = useState(false);

  // Poll server every 3 seconds to check if manager has approved
  useEffect(() => {
    let isMounted = true;

    const checkStatus = async () => {
      if (!isMounted) return;
      setIsChecking(true);
      try {
        // Onay durumu Supabase "profiles" tablosundan canlı okunur.
        const updated = await refreshOwnProfile(currentUser.id, currentUser.email);
        if (updated && isMounted) {
          setLocalUser(updated);
          if (updated.approvalStatus === 'approved') {
            onApproved(updated);
          }
        }
      } catch {
        // ignore network error during polling
      } finally {
        if (isMounted) setIsChecking(false);
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 3000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [currentUser.id, onApproved]);

  const isRejected = currentUser.approvalStatus === 'rejected';

  return (
    <div className="min-h-screen bg-[#0B132B] flex flex-col justify-center items-center p-4 sm:p-6 text-slate-100 relative overflow-hidden">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[550px] h-[550px] bg-gradient-to-tr from-[#2D9CDB]/15 to-[#2ED9A0]/15 rounded-full blur-3xl pointer-events-none"></div>

      <div className="w-full max-w-lg neon-glow-card rounded-3xl shadow-2xl overflow-hidden text-center relative z-10">
        {/* Header Banner */}
        <div className="bg-[#0e1b33] text-white p-6 sm:p-7 relative border-b border-[#2D9CDB]/30">
          <div className="flex justify-center mb-3 pt-2 pb-2">
            <div className="relative inline-flex items-center justify-center">
              <div className="logo-wave-ring-1" />
              <div className="logo-wave-ring-2" />
              <div className="relative z-10 p-3 rounded-2xl bg-[#13233F] neon-glow-card shadow-2xl">
                <BrandLogo size="lg" showSubtitle={true} />
              </div>
            </div>
          </div>
          <p className="text-xs text-[#2ED9A0] mt-2 font-bold tracking-wide">
            Güvenlik ve Yetkilendirme Kapısı
          </p>
        </div>

        {/* Status Body */}
        <div className="p-6 sm:p-8 space-y-6 bg-[#13233F]">
          {/* Animated Icon */}
          <div className="flex justify-center">
            {isRejected ? (
              <div className="w-20 h-20 rounded-full bg-red-950/60 border border-red-500/50 flex items-center justify-center text-red-400 shadow-inner">
                <XCircle className="w-10 h-10" />
              </div>
            ) : (
              <div className="w-20 h-20 rounded-full bg-amber-950/60 border border-amber-500/50 flex items-center justify-center text-amber-400 shadow-inner relative">
                <Clock className="w-10 h-10 animate-pulse" />
                <span className="absolute top-1 right-1 w-4 h-4 bg-amber-500 rounded-full animate-ping"></span>
              </div>
            )}
          </div>

          {/* User Profile Card */}
          <div className="bg-[#0e1b33] p-4 rounded-2xl border border-slate-700/60 flex items-center gap-4 text-left">
            <UserAvatar
              avatar={currentUser.avatar}
              name={currentUser.fullName}
              email={currentUser.email}
              className="w-14 h-14 rounded-full border-2 border-[#2ED9A0] shadow-xs shrink-0"
              textClassName="text-lg"
            />
            <div className="flex-1 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                Başvuran Kişi
              </span>
              <h3 className="text-base font-black text-white truncate">
                {currentUser.fullName}
              </h3>
              <p className="text-xs text-gray-400 truncate">{currentUser.email}</p>
              <span className="inline-block mt-1 px-2 py-0.5 rounded text-[11px] font-bold bg-[#13233F] text-[#2ED9A0] border border-[#2ED9A0]/40">
                Talep Edilen Görev: {currentUser.role}
              </span>
            </div>
          </div>

          {/* Main Message Block */}
          {isRejected ? (
            <div className="space-y-2">
              <h2 className="text-xl font-black text-red-400">
                Kaydın Reddedildi
              </h2>
              <p className="text-sm text-gray-400 max-w-md mx-auto">
                Üyeliğiniz yönetici tarafından onaylanmadı. Detaylı bilgi için kurum yöneticinizle irtibata geçebilirsiniz.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-950/60 border border-amber-500/40 text-amber-300 text-xs font-black">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                ONAY BEKLEME MODU
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                KAYDIN ALINDI. YÖNETİCİ ONAYI BEKLENİYOR.
              </h2>
              <p className="text-sm text-gray-300 font-semibold max-w-md mx-auto">
                Onaylanınca otomatik olarak içeri girebileceksin.
              </p>
              <div className="text-xs text-gray-400 flex items-center justify-center gap-2 pt-2">
                <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin text-[#2ED9A0]' : ''}`} />
                <span>Onay durumu canlı kontrol ediliyor (sayfayı açık tutabilirsiniz)...</span>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="pt-2 flex flex-col gap-2">
            <button
              onClick={onLogout}
              className="w-full py-3 rounded-xl border border-slate-700 bg-[#0e1b33] text-gray-300 hover:text-white hover:bg-[#1a3158] font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Farklı Hesapla Giriş Yap / Çıkış Yap</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
