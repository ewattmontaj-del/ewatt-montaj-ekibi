import React from 'react';
import { ActiveTab, AppUser, UserTheme } from '../types';
import { BrandLogo } from './BrandLogo';
import { UserAvatar } from './UserAvatar';
import { NotificationBell } from './NotificationBell';
import { Wrench, Plus, Package, ShieldCheck, Sun, Moon, History, Boxes, Bell } from 'lucide-react';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onOpenNewRecordModal: () => void;
  activeCount: number;
  newOrdersCount?: number;
  currentUser: AppUser;
  onOpenProfile: () => void;
  pendingApprovalsCount?: number;
  theme: UserTheme;
  onToggleTheme: () => void;
  /** Gerçek veritabanı bağlantı durumu: yeşil/kırmızı yanıp sönen LED. */
  isDbConnected: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onTabChange,
  onOpenNewRecordModal,
  activeCount,
  newOrdersCount = 0,
  currentUser,
  onOpenProfile,
  pendingApprovalsCount = 0,
  theme,
  onToggleTheme,
  isDbConnected,
}) => {
  const isManager =
    currentUser.role === 'Müdür' ||
    currentUser.role === 'Yönetici' ||
    currentUser.role === 'admin' ||
    currentUser.isFounder;

  // 'panel' = Teknik Servis. Yeni cihaz kaydı yalnızca bu sekmede gösterilir.
  const isTeknikServis = activeTab === 'panel';

  const allTabs: { id: ActiveTab; label: string; icon: React.ReactNode; badge?: number; badgeColor?: string }[] = [
    {
      id: 'panel',
      label: 'TEKNİK SERVİS',
      icon: <Wrench className="w-5 h-5" />,
      badge: activeCount > 0 ? activeCount : undefined,
    },
    {
      id: 'stok',
      label: 'STOK & ÜRETİM',
      icon: <Boxes className="w-5 h-5" />,
    },
    {
      id: 'siparisler',
      label: 'SİPARİŞLER',
      icon: <Package className="w-5 h-5" />,
      badge: newOrdersCount > 0 ? newOrdersCount : undefined,
      badgeColor: 'red',
    },
    {
      id: 'gecmis',
      label: 'İŞLEM GEÇMİŞİ',
      icon: <History className="w-5 h-5" />,
    },
  ];

  // Add ONAY BEKLEYENLER tab for managers
  if (isManager) {
    allTabs.push({
      id: 'onaylar',
      label: 'ONAY BEKLEYENLER',
      icon: <ShieldCheck className="w-5 h-5" />,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
      badgeColor: 'amber',
    });
  }

  // Herkes tüm sekmeleri görür (e-posta tabanlı kısıtlama kaldırıldı).
  const tabs = allTabs;

  return (
    <header className="theme-header-bg sticky top-0 z-40 pb-1">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        {/* En üstteki EWatt logolu kart */}
        <div className="neon-glow-card relative rounded-2xl px-3 sm:px-6 py-2.5 sm:py-3 my-2 sm:my-2.5 flex items-center justify-between gap-2 sm:gap-3 flex-wrap sm:flex-nowrap">
          <div className="shrink min-w-0">
            <BrandLogo size="md" showSubtitle={true} />
          </div>

          {/* Right Area: New Device Record + Güneş/Ay Butonu + User Profile */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 ml-auto">
            {isTeknikServis && (
              <button
                onClick={onOpenNewRecordModal}
                className="flex items-center gap-1 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-xs sm:text-sm rounded-xl transition-all cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.5]" />
                <span className="hidden sm:inline">Yeni Cihaz Kaydı</span>
                <span className="sm:hidden text-xs">Yeni</span>
              </button>
            )}

            {/* Güneş / Ay Butonu (Kişiye Özel Kalıcı Tema Seçici) */}
            <button
              onClick={onToggleTheme}
              className={`p-1.5 sm:px-3 sm:py-2 rounded-xl sm:rounded-2xl flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer border ${
                theme === 'light'
                  ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
                  : 'bg-[#0e1b33] hover:bg-[#152a4e] border-[#2D9CDB]/40 text-[#2ED9A0]'
              }`}
              title={theme === 'light' ? 'Koyu / Lacivert Temaya Geç' : 'Açık / Beyaz Temaya Geç'}
              aria-label={theme === 'light' ? 'Koyu / Lacivert Temaya Geç' : 'Açık / Beyaz Temaya Geç'}
            >
              {theme === 'light' ? (
                <>
                  <Moon className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-700 fill-indigo-700/20" />
                  <span className="hidden md:inline text-xs font-black text-slate-800">Lacivert</span>
                </>
              ) : (
                <>
                  <Sun className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 fill-amber-400/20 animate-spin-slow" />
                  <span className="hidden md:inline text-xs font-black text-amber-300">Beyaz</span>
                </>
              )}
            </button>

            {/* Uygulama içi bildirimler */}
            <NotificationBell />

            {/* Profile Avatar & Pill (Clickable) */}
            <button
              onClick={onOpenProfile}
              className="flex items-center gap-1.5 sm:gap-2 p-1 sm:pr-3 rounded-xl sm:rounded-2xl hover:bg-[#152a4e]/20 transition-colors cursor-pointer group text-left border border-[#2D9CDB]/40 bg-[#0e1b33]/40 shrink-0"
              title="Profilimi Görüntüle / Düzenle"
            >
              <div className="relative shrink-0">
                <UserAvatar
                  avatar={currentUser.avatar}
                  name={currentUser.fullName}
                  email={currentUser.email}
                  className="w-7 h-7 sm:w-9 sm:h-9 rounded-full border-2 border-[#2ED9A0] group-hover:scale-105 transition-transform"
                  textClassName="text-[10px] sm:text-xs"
                />
                <span className="absolute bottom-0 right-0 w-2 h-2 sm:w-2.5 sm:h-2.5 bg-[#2ED9A0] border border-[#13233F] rounded-full"></span>
              </div>
              <div className="hidden sm:block leading-tight">
                <div className="text-xs font-black theme-text-primary group-hover:text-[#2ED9A0] transition-colors truncate max-w-[120px]">
                  {currentUser.fullName}
                </div>
                <div className="text-[10px] font-bold text-gray-400">
                  {currentUser.role}
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Üst menü sekmeleri */}
        <nav className="neon-glow-card rounded-2xl px-2 sm:px-4 py-1.5 my-2 flex items-center gap-1.5 sm:gap-4 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            // Yalnızca sol taraftaki ikon bağlantı durumuna göre yanıp söner; yazı sabit kalır.
            // Aktif yeşil sekmede koyu ton, pasif sekmede parlak yeşil/kırmızı kullanılır.
            const iconTone = isDbConnected
              ? isActive
                ? 'text-slate-950'
                : 'text-emerald-400'
              : isActive
              ? 'text-red-950'
              : 'text-red-500';
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[#2ED9A0] text-slate-950 font-black shadow-md'
                    : 'text-gray-300 hover:text-white hover:bg-[#0e1b33]'
                }`}
              >
                <span
                  className={`ewatt-nav-icon shrink-0 ${iconTone} ${
                    isDbConnected ? '' : 'ewatt-nav-icon--offline'
                  }`}
                  aria-label={isDbConnected ? 'Veritabanı bağlı' : 'Veritabanı bağlantısı yok'}
                  title={isDbConnected ? 'Veritabanı bağlı' : 'Veritabanı bağlantısı yok'}
                >
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full font-black ${
                      tab.badgeColor === 'red'
                        ? 'bg-red-500 text-white animate-pulse'
                        : tab.badgeColor === 'amber'
                        ? 'bg-amber-400 text-slate-950 animate-pulse'
                        : isActive
                        ? 'bg-slate-950 text-[#2ED9A0] font-black'
                        : 'bg-[#0e1b33] text-gray-200 border border-[#2D9CDB]/30'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
