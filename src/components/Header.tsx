import React from 'react';
import { ActiveTab, AppUser, UserTheme } from '../types';
import { BrandLogo } from './BrandLogo';
import { NotificationBell } from './NotificationBell';
import { Wrench, Plus, Package, ShieldCheck, Sun, Moon, History, Boxes, Bell, CircuitBoard, TrendingUp } from 'lucide-react';
import { isDizgiRole, roleLabel } from '../lib/roles';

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
  /** Gerçek veritabanı bağlantı durumu: sekme ikonlarında sabit yeşil/kırmızı renk. */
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

  /** TEKNİK SERVİS, SİPARİŞLER ve ONAY BEKLEYENLER rozetleri birebir aynı canlı kırmızı stili kullanır. */
  const KIRMIZI_ROZET =
    'servis-badge-red bg-red-500 text-white ring-1 ring-white/80 animate-pulse';

  /** İkonlar yanıp sönmez; bağlantı durumuna göre düz yeşil/kırmızı renk uygulanır. */
  const ICON_BAGLANTI_SINIFI = isDbConnected
    ? 'text-emerald-500 ewatt-nav-icon--online'
    : 'text-red-500 ewatt-nav-icon--offline';

  const allTabs: { id: ActiveTab; label: string; icon: React.ReactNode; badge?: number }[] = [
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
    },
    {
      id: 'satis',
      label: 'SATIŞ PERFORMANSI',
      icon: <TrendingUp className="w-5 h-5" />,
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
    });
  }

  // DİZGİ ATÖLYESİ: diğer tüm sekmeler tamamen gizlenir; yalnızca kendi ekranı.
  const dizgiOnly = isDizgiRole(currentUser.role);
  const tabs: typeof allTabs = dizgiOnly
    ? [{
        id: 'dizgi',
        label: 'DİZGİ & ARA STOK',
        icon: <CircuitBoard className="w-5 h-5" />,
      }]
    : allTabs;

  return (
    <header className="theme-header-bg sticky top-0 z-40 pb-1">
      <div className="w-full px-3 lg:px-5">
        {/* En üstteki EWatt logolu kart */}
        <div className="neon-glow-card relative rounded-2xl px-3 lg:px-5 py-2.5 my-2 flex items-center justify-between gap-2 sm:gap-3 flex-wrap md:flex-nowrap">
          <div className="min-w-0 w-full md:w-auto">
            <BrandLogo size="md" showSubtitle={true} />
          </div>

          {/* Right Area: New Device Record + Güneş/Ay Butonu + EW Monogram */}
          {/* Mobilde marka satırının altında tam genişlik: "+ Yeni Servis" solda esner,
              tema / bildirim / EW avatar ikonları sağda hizalı kalır. */}
          <div className="flex items-center justify-end gap-2 sm:gap-3 w-full md:w-auto md:shrink-0 md:ml-auto">
            {isTeknikServis && (
              <button
                onClick={onOpenNewRecordModal}
                className="flex-1 md:flex-none flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 sm:py-2.5 min-h-11 sm:min-h-0 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-xs sm:text-sm rounded-xl transition-all cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5] shrink-0" />
                <span className="whitespace-nowrap sm:hidden">Yeni Servis</span>
                <span className="whitespace-nowrap hidden sm:inline">Yeni Servis Kaydı</span>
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

            {/* Uygulama içi bildirimler: Dizgi Atölyesi yalnızca kendi portal
                satırındaki Bildirimler düğmesini kullanır; üst zil gizlidir. */}
            {!dizgiOnly && <NotificationBell />}

            {/* Profile Avatar & Pill (Clickable) */}
            <button
              onClick={onOpenProfile}
              className="flex items-center gap-1.5 sm:gap-2 p-1 sm:pr-3 rounded-xl sm:rounded-2xl hover:bg-[#152a4e]/20 transition-colors cursor-pointer group text-left border border-[#2D9CDB]/40 bg-[#0e1b33]/40 shrink-0"
              title="Profilimi Görüntüle / Düzenle"
            >
              <div className="relative shrink-0">
                <div
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-br from-[#2ED9A0] to-[#2D9CDB] text-[#0B132B] flex items-center justify-center font-black text-[11px] sm:text-xs tracking-tight border-2 border-[#2ED9A0] group-hover:scale-105 transition-transform select-none"
                  aria-label="EW Monogram"
                >
                  EW
                </div>
                <span className="absolute bottom-0 right-0 w-2 h-2 sm:w-2.5 sm:h-2.5 bg-[#2ED9A0] border border-[#13233F] rounded-full"></span>
              </div>
              <div className="hidden sm:block leading-tight">
                <div className="text-xs font-black theme-text-primary group-hover:text-[#2ED9A0] transition-colors truncate max-w-[180px]">
                  {currentUser.fullName}
                </div>
                <div className="text-[10px] font-bold text-gray-400">
                  {roleLabel(currentUser.role)}
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Üst menü sekmeleri */}
        <nav className="neon-glow-card rounded-2xl px-2 sm:px-4 py-1.5 my-2 flex items-center gap-1.5 sm:gap-4 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            // İkonlar kesinlikle yanıp sönmez ve parlamaz. Aktif yeşil sekmede ikon koyu kalır;
            // pasif sekmelerde bağlantı durumuna göre düz emerald-500 / red-500 kullanılır.
            const iconSinifi = isActive
              ? 'text-slate-950 ewatt-nav-icon--active'
              : ICON_BAGLANTI_SINIFI;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[#2ED9A0] border border-transparent text-slate-950 font-black'
                    : 'appearance-none bg-transparent border border-slate-700/50 text-gray-300 hover:text-white hover:bg-[#0e1b33]'
                }`}
              >
                <span
                  className={`ewatt-nav-icon shrink-0 ${iconSinifi}`}
                  aria-label={isDbConnected ? 'Veritabanı bağlı' : 'Veritabanı bağlantısı yok'}
                  title={isDbConnected ? 'Veritabanı bağlı' : 'Veritabanı bağlantısı yok'}
                >
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className={`text-xs px-2 py-0.5 rounded-full font-black ${KIRMIZI_ROZET}`}>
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
