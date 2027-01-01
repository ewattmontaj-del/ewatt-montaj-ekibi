/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DeviceRecord, DeviceStatus, ActiveTab, AppUser, UserTheme } from './types';
import { 
  loadDevices, 
  saveDevices, 
  loadDevicesFromSupabase,
  mapSupabaseDeviceToRecord,
  getTodayDateString
} from './storage';
import { 
  createDeviceSupabase, 
  updateDeviceSupabase, 
  updateDeviceStatusSupabase, 
  deleteDeviceSupabase,
  supabase
} from './supabaseClient';
import { getCurrentUser, setCurrentUser } from './authService';
import { restoreSession, signOutSupabase, saveOwnProfileFields } from './authSupabase';
import { initPushForUser, logoutPush } from './notifications';
import { notifyApp, setNotificationAudience } from './lib/appNotifications';
import { enablePushForUser, disablePushForUser } from './lib/pushNotifications';
import { Header } from './components/Header';
import { TeknikServis } from './components/TeknikServis';
import { IadeDegisim } from './components/IadeDegisim';
import { Customers } from './components/Customers';
import { DeviceTracking } from './components/DeviceTracking';
import { CustomerModal } from './components/CustomerModal';
import { ShippingModal } from './components/ShippingModal';
import { CustomerTrackingPage } from './components/CustomerTrackingPage';
import { DizgiTrackingPage } from './components/DizgiTrackingPage';
import { DizgiPortalPage } from './stok/DizgiPortalPage';
import { isDizgiRole, notificationUnit } from './lib/roles';
import { ServiceReceiptModal } from './components/ServiceReceiptModal';
import { Siparisler } from './components/Siparisler';
import { SatisPerformansi } from './components/SatisPerformansi';
import { AuthScreen } from './components/AuthScreen';
import { PasswordRecoveryModal } from './components/PasswordRecoveryModal';
import { PendingApprovalScreen } from './components/PendingApprovalScreen';
import { ProfileModal } from './components/ProfileModal';
import { ApprovalManagement } from './components/ApprovalManagement';
import { Toast, ToastMessage } from './components/Toast';
import { BrandLogo, CorporateTitle } from './components/BrandLogo';
import { AuditLog } from './components/AuditLog';
import { StokModule } from './stok/StokModule';
import { WifiOff, RefreshCw } from 'lucide-react';
import { formatTimeTR } from './utils/dateFormat';
import { GunlukDuaModal } from './components/GunlukDuaModal';

/** TEKNİK SERVİS içindeki bölümler. */
type ServisSection = 'servis' | 'cihaz_takip' | 'musteriler' | 'iade_degisim';

/** Eski üst sekmeleri (URL / toast / Panel butonu) ilgili bölüme yönlendirir. */
const LEGACY_SERVIS_SECTIONS: Record<string, ServisSection> = {
  musteriler: 'musteriler',
  cihaz_takip: 'cihaz_takip',
  cihaz_takibi: 'cihaz_takip',
  teknik_servis: 'servis',
};

export default function App() {
  // Authentication & Persistent User Session
  const [user, setUser] = useState<AppUser | null>(() => getCurrentUser());
  // Sayfa yenilenince Supabase oturumu doğrulanana kadar splash gösterilir
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);
  // E-postadaki şifre sıfırlama bağlantısıyla gelindiğinde yeni şifre penceresi.
  const [passwordRecoveryOpen, setPasswordRecoveryOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);

  // App Data State - Supabase Canlı Bağlantı
  const [devices, setDevices] = useState<DeviceRecord[]>(() => loadDevices());
  const [isDevicesLoading, setIsDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const [devicesLastChecked, setDevicesLastChecked] = useState<string>(() => formatTimeTR());

  const [activeTab, setActiveTab] = useState<ActiveTab>('panel');
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    // Dış Kart Dizgi linki yenilense bile ?dizgi=TOKEN korunmalı; aksi halde
    // ?tab= ile birlikte gelen link token'ı kaybeder ve giriş ekranına düşer.
    if (params.has('dizgi') || params.has('portal')) return;
    const t = params.get("tab");
    if (!t) return;
    // Kaldırılan CİHAZ FİYAT TABLOSU bağlantıları ana sayfaya yönlendirilir.
    const removedPriceTabs = ['fiyat', 'fiyat_tablosu', 'fiyat-tablosu', 'fiyattablosu', 'price_table'];
    setActiveTab(removedPriceTabs.includes(t.toLowerCase()) ? 'panel' : (t as ActiveTab));
    history.replaceState({}, "", "/");
  }, []);

  // TEKNİK SERVİS tek üst sekme; bölüm seçimi kendi state'inde tutulur.
  const [servisSection, setServisSection] = useState<ServisSection>('servis');

  useEffect(() => {
    const section = LEGACY_SERVIS_SECTIONS[activeTab as string];
    if (!section) return;
    setServisSection(section);
    setActiveTab('panel');
  }, [activeTab]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Kargo -> teslim geçiş bildirimi için önceki durum haritası.
  // İlk yüklemede null olduğundan bildirim tetiklenmez; yalnızca
  // gerçek bir "Kargoda" -> "Teslim Edildi" geçişinde bildirim gösterilir.
  const prevStatusesRef = useRef<Map<string, string> | null>(null);
  // Aynı cihaz için art arda gelen yenilemelerde bildirimin tekrarlanmasını önler.
  const deliveredToastRef = useRef<Map<string, number>>(new Map());
  // Teslim bildirimine tıklanınca cihaz takibi sekmesinde ilgili kartı vurgular.
  const [focusDeviceId, setFocusDeviceId] = useState<string | null>(null);

  // Modal State
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [deviceToEdit, setDeviceToEdit] = useState<DeviceRecord | null>(null);
  // "Kargoya Ver" / sevkiyat modalı için seçilen cihaz
  const [shippingDevice, setShippingDevice] = useState<DeviceRecord | null>(null);

  // Online / Offline durumu (İnternet kesilince uygulama çökmesin, "Bağlantı yok, tekrar dene" göstersin)
  const [isOnline, setIsOnline] = useState<boolean>(() => typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Üst menü LED'lerinin tek kaynağı: tarayıcı İnternet durumu + Supabase sağlık sorgusu.
  // İlk boyamada navigator.onLine kullanılır; ilk sağlık sorgusu gelince netleşir.
  const [isDbConnected, setIsDbConnected] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : false
  );

  useEffect(() => {
    let cancelled = false;

    const checkDbConnection = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        if (!cancelled) setIsDbConnected(false);
        return;
      }

      setIsOnline(true);

      // Oturum yokken (veya oturum geri yüklenirken) devices tablosuna istek
      // atma: Supabase isteği `anon` rolüyle gider ve 42501 üretir.
      if (!user || isRestoringSession) return;

      try {
        // Hafif sağlık sorgusu: tabloyu okur, satır döndürmez.
        const { error } = await supabase.from('devices').select('id').limit(1);
        if (!cancelled) setIsDbConnected(!error && !devicesError);
      } catch {
        if (!cancelled) setIsDbConnected(false);
      }
    };

    const handleOnline = () => void checkDbConnection();
    const handleOffline = () => {
      setIsOnline(false);
      setIsDbConnected(false);
    };

    void checkDbConnection();
    const intervalId = window.setInterval(() => void checkDbConnection(), 15000);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [devicesError, user?.id, isRestoringSession]);

  // Oturum geri yükleme (Supabase Auth):
  // Sayfa yenilendiğinde geçerli oturum varsa rol / onay durumu profiles
  // tablosundan tekrar okunur. Oturum yoksa yerel ayna temizlenir.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const restored = await restoreSession();
        if (cancelled) return;
        if (restored) {
          setUser(restored);
          setCurrentUser(restored);
        } else {
          if (getCurrentUser()) setCurrentUser(null);
          setUser(null);
        }
      } catch (err) {
        // Geçici ağ hatası: mevcut durum korunur, veri yüklemeleri hatayı gösterir.
        console.warn('Oturum geri yüklenemedi:', err);
      } finally {
        if (!cancelled) setIsRestoringSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Şifre sıfırlama bağlantısı: Supabase PASSWORD_RECOVERY olayı veya URL'deki
  // type=recovery parametresi yakalanır; kurtarma belirteçleri URL'den temizlenir.
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const urlRecovery =
      urlParams.get('type') === 'recovery' || hashParams.get('type') === 'recovery';
    if (urlRecovery) setPasswordRecoveryOpen(true);

    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecoveryOpen(true);
    });

    if (urlRecovery) {
      const temizUrl = new URL(window.location.href);
      temizUrl.hash = '';
      [
        'type',
        'code',
        'access_token',
        'refresh_token',
        'expires_in',
        'token_type',
      ].forEach((anahtar) => temizUrl.searchParams.delete(anahtar));
      window.history.replaceState(
        window.history.state,
        '',
        temizUrl.pathname + temizUrl.search
      );
    }

    return () => data.subscription.unsubscribe();
  }, []);

  // Kişiye özel, kalıcı tema: 'dark' (Lacivert) | 'light' (Beyaz)
  // NOT: Bu hook'lar erken return'lerden ÖNCE tanımlanır (React kuralı —
  // koşullu render'larda hook sayısı değişmemeli).
  const userTheme: UserTheme = user?.theme || 'dark';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', userTheme);
  }, [userTheme]);

  useEffect(() => {
    const syncStatusBar = async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (!Capacitor.isNativePlatform()) return;
        const { StatusBar, Style } = await import('@capacitor/status-bar');
        if (userTheme === 'light') {
          await StatusBar.setStyle({ style: Style.Light });
          await StatusBar.setBackgroundColor({ color: '#F1F5F9' });
        } else {
          await StatusBar.setStyle({ style: Style.Dark }); // dark background => light/white icons
          await StatusBar.setBackgroundColor({ color: '#0e1b33' });
        }
      } catch {
        // StatusBar plugin not available (web/desktop) - ignore
      }
    };
    void syncStatusBar();
  }, [userTheme]);

  // OneSignal push: giriş yapan kullanıcıyı bu cihaza bağla; çıkışta bağı kaldır.
  // (OneSignal yapılandırılmamışsa yardımcılar sessizce hiçbir şey yapmaz.)
  // OneSignal hedefleme etiketleri (user_id / email / role / approved) girişte
  // ve bildirim izni değiştiğinde KESİN olarak yazılır. Etiketler cihaz
  // başınadır; izin verilmeden önce yazılsa bile izin sonrası tekrar yazılır.
  useEffect(() => {
    if (!user) {
      void logoutPush();
      return;
    }
    const writeTags = () =>
      void initPushForUser(user.id, {
        role: user.role,
        email: user.email,
        fullName: user.fullName,
        isFounder: user.isFounder,
        approvalStatus: user.approvalStatus,
      });
    writeTags();
    window.addEventListener('ewatt:push-permission', writeTags);
    return () => window.removeEventListener('ewatt:push-permission', writeTags);
  }, [user?.id, user?.role, user?.fullName, user?.email, user?.approvalStatus, user?.isFounder]);

  // Bildirim izni ve Web Push aboneliği girişten sonra istenir.
  // İzin verilmezse yalnızca uygulama içi bildirimler kullanılır.
  useEffect(() => {
    // Bildirim kapsamı tek noktada belirlenir: her rol yalnızca kendi birimine
    // hedeflenen dizgi bildirimlerini görür/ses alır; genel bildirimler herkese
    // görünür. Eski `dizgi` hesabı hem SMD hem DIP akışını izler.
    setNotificationAudience(user ? notificationUnit(user.role) : 'all');
    if (user) {
      void enablePushForUser(user.id, user.email, user.role || '');
    } else {
      void disablePushForUser();
    }
  }, [user?.id, user?.role]);

  // Fiş Modal State
  const [receiptDevice, setReceiptDevice] = useState<DeviceRecord | null>(null);

  // Toast Helper
  // durationMs: varsayılan 4000 ms. onClick: bildirime tıklanınca çalışır.
  const showToast = useCallback(
    (
      text: string,
      type: 'success' | 'info' | 'error' = 'info',
      options?: { durationMs?: number; onClick?: () => void }
    ) => {
      const id = `toast-${Date.now()}-${Math.random()}`;
      setToasts((prev) => [
        ...prev,
        { id, text, type, durationMs: options?.durationMs, onClick: options?.onClick },
      ]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, options?.durationMs ?? 4000);
    },
    []
  );

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const handleDeviceFocusHandled = useCallback(() => {
    setFocusDeviceId(null);
  }, []);

  // Müşteri Linki İzolasyonu:
  // Link ile gelen kullanıcı (URL'de ?track= olan) müşteridir ve sessionStorage ile kilitlenir.
  // Giriş şifresi sormaz, adres satırını silse bile asla yönetim paneline giremez, sadece kendi ekranını görür.
  const [isDirectCustomer] = useState<boolean>(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const trackParam = searchParams.get('track') || searchParams.get('musteri') || searchParams.get('takip');
      if (trackParam) {
        sessionStorage.setItem('ewatt_customer_lock', 'true');
        sessionStorage.setItem('ewatt_customer_code', trackParam.trim().toUpperCase());
        return true;
      }
      return sessionStorage.getItem('ewatt_customer_lock') === 'true';
    } catch {
      return false;
    }
  });

  const [customerCode, setCustomerCode] = useState<string | null>(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const trackParam = searchParams.get('track') || searchParams.get('musteri') || searchParams.get('takip');
      if (trackParam) return trackParam.trim().toUpperCase();
      return sessionStorage.getItem('ewatt_customer_code');
    } catch {
      return null;
    }
  });

  // Müşteri takip linki (?track=KOD): salt okunur SECURITY DEFINER RPC ile beslenir.
  // Anon oturum doğrudan customers/devices tablolarını okuyamaz.
  const [publicTrackDevice, setPublicTrackDevice] = useState<DeviceRecord | null>(null);

  const refreshPublicTrack = useCallback(async () => {
    if (!isDirectCustomer || !customerCode) {
      setPublicTrackDevice(null);
      return;
    }
    try {
      const { data, error } = await supabase.rpc('ewatt_public_track_get', {
        p_code: customerCode,
      });
      if (error || !data) {
        setPublicTrackDevice(null);
        return;
      }
      setPublicTrackDevice(mapSupabaseDeviceToRecord(data));
    } catch (err) {
      console.error('Müşteri takip kaydı okunamadı:', err);
      setPublicTrackDevice(null);
    }
  }, [isDirectCustomer, customerCode]);

  useEffect(() => {
    void refreshPublicTrack();
  }, [refreshPublicTrack]);

  // Kart Dizgi ortak takip linki (?dizgi=TOKEN): giriş ekranını atlar,
  // yalnızca public_token ile çalışan takip sayfasını açar.
  const [dizgiToken, setDizgiToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('dizgi')?.trim() || null;
    } catch {
      return null;
    }
  });

  // Admin İçeriden Önizleme Durumu
  const [adminPreviewDevice, setAdminPreviewDevice] = useState<DeviceRecord | null>(null);

  // Dinamik popstate / url takibi
  const handleUrlChange = useCallback(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const trackParam = searchParams.get('track') || searchParams.get('musteri') || searchParams.get('takip');
    if (trackParam) {
      setCustomerCode(trackParam.trim().toUpperCase());
    }
    setDizgiToken(searchParams.get('dizgi')?.trim() || null);
  }, []);

  useEffect(() => {
    window.addEventListener('popstate', handleUrlChange);
    return () => window.removeEventListener('popstate', handleUrlChange);
  }, [handleUrlChange]);

  // Supabase'den cihaz kayıtlarını canlı yükle (Mock ve örnek veri kaldırıldı)
  const reloadDevices = useCallback(async (silent = false) => {
    if (!silent) setIsDevicesLoading(true);
    setDevicesError(null);
    try {
      const liveDevices = await loadDevicesFromSupabase();

      // ---- Kargoda -> Teslim Edildi geçiş tespiti ----
      // prevStatusesRef ilk yüklemede null olduğu için sayfa açılışında
      // bildirim gösterilmez. Yalnızca gerçek geçişte tetiklenir.
      const previousStatuses = prevStatusesRef.current;
      if (previousStatuses) {
        const now = Date.now();
        for (const device of liveDevices) {
          const wasInTransit = previousStatuses.get(device.id) === 'Kargoda';
          const isNowDelivered = device.status === 'Teslim Edildi';
          if (!wasInTransit || !isNowDelivered) continue;

          const lastNotified = deliveredToastRef.current.get(device.id) ?? 0;
          if (now - lastNotified < 10000) continue;
          deliveredToastRef.current.set(device.id, now);

          showToast(
            `${device.trackingCode} müşteri tarafından teslim alındı`,
            'success',
            {
              durationMs: 5000,
              onClick: () => {
                setActiveTab('cihaz_takip');
                setFocusDeviceId(device.id);
              },
            }
          );
        }
      }
      prevStatusesRef.current = new Map(liveDevices.map((d) => [d.id, d.status]));

      setDevices(liveDevices);

      // Açık detay/modal varsa aynı kaydın güncel haliyle senkronize et.
      const syncWithLive = (current: DeviceRecord | null): DeviceRecord | null =>
        current ? liveDevices.find((d) => d.id === current.id) ?? current : current;
      setReceiptDevice(syncWithLive);
      setAdminPreviewDevice(syncWithLive);
      setShippingDevice(syncWithLive);

      setDevicesLastChecked(formatTimeTR());
    } catch (err: any) {
      console.error('Supabase load devices error:', err);
      setDevicesError('Supabase veri tabanına bağlanılamadı.');
    } finally {
      if (!silent) setIsDevicesLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    // Oturum hazır olmadan devices sorgusu anon rolüyle gider; bekle.
    if (!user || isRestoringSession) return;
    reloadDevices(false);
    const interval = setInterval(() => {
      reloadDevices(true);
    }, 4000);
    return () => clearInterval(interval);
  }, [reloadDevices, user?.id, isRestoringSession]);

  // Supabase Realtime: müşteri "Teslim Aldım" dediğinde admin paneli
  // sayfa yenilenmeden güncellensin. (4 sn'lik yenileme yedek olarak kalır.)
  useEffect(() => {
    // Oturum yokken realtime kanalı da açılmaz; anon isteklerini önler.
    if (!user || isRestoringSession) return;
    // Benzersiz kanal adı: StrictMode / yeniden bağlanmalarda çakışmayı önler.
    const channelName = `ewatt-devices-realtime-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'devices' },
        () => {
          // Bildirim burada gönderilmez: payload'da işlemi yapan kullanıcı yok ve
          // aynı değişiklik tüm açık istemcilere düşer. notifyApp/sendPush yalnızca
          // işlemi başlatan akışta (handleUpdateStatus / sevkiyat) çağrılır.
          reloadDevices(true);
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('devices realtime aboneliği aktif.');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('devices realtime aboneliği kurulamadı:', status);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [reloadDevices, user?.id, isRestoringSession]);

  // Handle Device Record Add / Edit -> Supabase
  const handleSaveRecord = async (savedRecord: DeviceRecord) => {
    const isEdit = deviceToEdit !== null;
    try {
      if (isEdit) {
        await updateDeviceSupabase(savedRecord.id, {
          fullName: savedRecord.fullName,
          phone: savedRecord.phone,
          email: savedRecord.email,
          device: savedRecord.device,
          brandModel: savedRecord.brandModel,
          seriNo: savedRecord.seriNo,
          complaint: savedRecord.complaint,
          replacedParts: savedRecord.replacedParts,
          technician: savedRecord.technician,
          warrantyStatus: savedRecord.warrantyStatus,
          status: savedRecord.status,
          deliveredDate: savedRecord.deliveredDate,
          cargoCompany: savedRecord.cargoCompany,
          cargoTrackingNo: savedRecord.cargoTrackingNo,
        });
        showToast(`${savedRecord.fullName} kaydı Supabase'de güncellendi.`, 'success');
      } else {
        await createDeviceSupabase({
          trackingCode: savedRecord.trackingCode,
          fullName: savedRecord.fullName,
          phone: savedRecord.phone,
          email: savedRecord.email,
          device: savedRecord.device,
          brandModel: savedRecord.brandModel,
          seriNo: savedRecord.seriNo,
          complaint: savedRecord.complaint,
          replacedParts: savedRecord.replacedParts,
          technician: savedRecord.technician,
          warrantyStatus: savedRecord.warrantyStatus,
          // Yeni kayıtlar her zaman "Teslim Alındı" olarak açılır; kargo bilgisi kaydedilmez.
          status: 'Teslim Alındı',
          deliveredDate: '',
        });
        showToast(`Yeni cihaz & müşteri Supabase'e kaydedildi: ${savedRecord.fullName}`, 'success');
        notifyApp({
          type: 'record',
          title: 'Yeni servis kaydı',
          body: `${savedRecord.fullName} • ${savedRecord.brandModel ?? savedRecord.device} • ${savedRecord.device}`,
          actor: user?.fullName || user?.email,
        });
      }
      reloadDevices(true);
    } catch (err: any) {
      console.error('Save to Supabase error:', err);
      showToast('Kayıt oluşturulurken bir hata oluştu: ' + (err?.message || ''), 'error');
    }
    setDeviceToEdit(null);
  };

  // Handle Delete Device -> Supabase
  const handleDeleteRecord = async (deviceId: string) => {
    const deleted = devices.find((d) => d.id === deviceId);
    try {
      await deleteDeviceSupabase(deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      showToast(`${deleted ? deleted.fullName : 'Cihaz'} Supabase'den silindi.`, 'info');
    } catch (err: any) {
      console.error('Delete from Supabase error:', err);
      showToast('Silme işlemi başarısız: ' + (err?.message || ''), 'error');
    }
  };

  // Handle Device Status Update -> Supabase
  const handleUpdateStatus = async (deviceId: string, newStatus: DeviceStatus) => {
    // "Kargoda" durumuna yalnızca "Kargoya Ver" modalı ile geçilebilir.
    if (newStatus === 'Kargoda') {
      showToast('Kargoda durumuna yalnızca "Kargoya Ver" butonu ile geçilebilir.', 'error');
      return;
    }

    const targetDevice = devices.find((d) => d.id === deviceId) || null;
    const isNowDelivered = newStatus === 'Teslim Edildi';
    const deliveredDate = isNowDelivered ? getTodayDateString() : undefined;

    // "Teslime Hazır" seçildiğinde kargo modalı Supabase yanıtını beklemeden
    // hemen açılır. Böylece ağ gecikmesi/hatası modalın açılmasını engellemez.
    if (newStatus === 'Teslime Hazır' && targetDevice) {
      setShippingDevice({ ...targetDevice, status: 'Teslime Hazır' });
    }

    // Optimistic local update
    setDevices((prev) =>
      prev.map((d) => {
        if (d.id === deviceId) {
          return {
            ...d,
            status: newStatus,
            deliveredDate: isNowDelivered
              ? (d.deliveredDate || getTodayDateString())
              : d.deliveredDate,
            updatedAt: new Date().toISOString(),
          };
        }
        return d;
      })
    );

    // Admin kendi eliyle durum değiştirdiğinde "müşteri teslim aldı"
    // bildirimi tetiklenmesin diye geçiş haritasını da güncelle.
    prevStatusesRef.current?.set(deviceId, newStatus);

    // Save to Supabase
    try {
      await updateDeviceStatusSupabase(deviceId, newStatus, deliveredDate);
      showToast(`Durum "${newStatus}" olarak Supabase'e yazıldı.`, 'success');
      // Yalnızca eski durum yeni durumdan farklıysa bildirim gönder; payload'da
      // kullanıcı bilgisi olmadığı için bu çağrı işlemi başlatan istemcidedir.
      if (targetDevice && targetDevice.status !== newStatus) {
        notifyApp({
          type: 'status',
          title: 'Cihaz durumu',
          body: `${targetDevice.fullName} • ${newStatus}`,
          actor: user?.fullName || user?.email,
        });
      }
      reloadDevices(true);
    } catch (err: any) {
      console.error('Supabase update status error:', err);
      showToast('Durum Supabase\'e kaydedilemedi: ' + (err?.message || ''), 'error');
    }
  };

  // Sevkiyat modalı sunucuda başarıyla kaydedildiğinde listeyi tazele.
  const handleShippingSaved = () => {
    const device = shippingDevice;
    showToast(
      device ? `${device.fullName} kargoya verildi.` : 'Cihaz kargoya verildi.',
      'success'
    );
    // markShipped cihazı "Kargoda" durumuna geçirir (src/lib/shippingApi.ts:166).
    // Bildirim yalnızca işlemi başlatan bu istemcide üretilir.
    if (device) {
      notifyApp({
        type: 'status',
        title: 'Cihaz durumu',
        body: `${device.fullName} • Kargoda`,
        actor: user?.fullName || user?.email,
      });
    }
    reloadDevices(true);
  };

  // Admin panelinden "Müşteri Linki"ne tıklandığında önizleme aç
  const handleOpenCustomerPreview = (device: DeviceRecord) => {
    setAdminPreviewDevice(device);
  };

  // Open Service Slip / Receipt Modal
  const handleOpenReceipt = (device: DeviceRecord) => {
    setReceiptDevice(device);
  };

  // Sipariş Sayısı
  const [newOrdersCount, setNewOrdersCount] = useState<number>(0);

  /**
   * Üst menü sayaçlarının tek kaynağı: sekme açılmamış olsa bile sayfa açılınca
   * (ve oturum doğrulandığında) veritabanından okunur. Realtime, online dönüşü
   * ve periyodik senkronizasyon da aynı fonksiyonu kullanır.
   */
  const loadHeaderCounts = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('jobs')
        .select('id', { count: 'exact', head: true })
        .in('status', ['Yeni Sipariş Geldi', 'Yeni', 'Beklemede']);
      if (!error) setNewOrdersCount(count ?? 0);
    } catch (err) {
      console.warn('Sipariş sayacı yüklenemedi:', err);
    }

    try {
      const { count, error } = await supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('approval_status', 'pending');
      if (!error) setPendingApprovalsCount(count ?? 0);
    } catch (err) {
      console.warn('Onay bekleyen kullanıcı sayacı yüklenemedi:', err);
    }
  }, []);

  // Açılış / oturum geri yükleme sonrası sayaçları hemen yükle.
  useEffect(() => {
    if (!user || isRestoringSession) return;
    void loadHeaderCounts();
  }, [user?.id, user?.approvalStatus, isRestoringSession, loadHeaderCounts]);

  // Realtime: jobs tablosuna yeni sipariş / durum değişikliği ve profiles
  // tablosuna yeni kayıt veya onay işlemi düşünce rozetler anında güncellenir.
  // Realtime kurulamazsa 10 sn'lik senkron yenileme yedek olarak kalır.
  useEffect(() => {
    if (!user || isRestoringSession) return;

    const channelName = `ewatt-header-counts-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'jobs' },
        () => void loadHeaderCounts()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => void loadHeaderCounts()
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('Üst menü sayaçları realtime aboneliği aktif.');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('Üst menü sayaçları realtime aboneliği kurulamadı:', status);
        }
      });

    const refresh = () => void loadHeaderCounts();
    const handleVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const intervalId = window.setInterval(refresh, 10000);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', handleVisible);

    return () => {
      supabase.removeChannel(channel);
      window.clearInterval(intervalId);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [user?.id, isRestoringSession, loadHeaderCounts]);

  // Active in-shop repairs count (not yet delivered)
  const activeRepairsCount = devices.filter((d) => d.status !== 'Teslim Edildi').length;

  // 0.25 ŞİFRE SIFIRLAMA: kurtarma bağlantısıyla gelindiyse yeni şifre penceresi,
  // oturum açılana kadar normal ekranların yerine gösterilir (tema korunur).
  if (passwordRecoveryOpen) {
    return (
      <>
        <PasswordRecoveryModal
          onSuccess={(authenticatedUser) => {
            setUser(authenticatedUser);
            setCurrentUser(authenticatedUser);
            setPasswordRecoveryOpen(false);
            showToast('Şifreniz güncellendi. Oturumunuz açıldı.', 'success');
          }}
          onCancel={() => {
            // Kurtarma bağlantısının açtığı geçici oturum kapatılır; kullanıcı
            // giriş ekranına döner ve yeni şifresini daha sonra belirleyebilir.
            void signOutSupabase();
            if (getCurrentUser()) setCurrentUser(null);
            setUser(null);
            setPasswordRecoveryOpen(false);
          }}
        />
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // 0. İNTERNET BAĞLANTISI KESİLİNCE ÇÖKMESİN - 'Bağlantı yok, tekrar dene' EKRANI
  if (!isOnline) {
    return (
      <div className="min-h-screen bg-[#0B132B] text-slate-100 flex items-center justify-center p-4">
        <div className="neon-glow-card max-w-md w-full p-8 rounded-3xl text-center space-y-6 shadow-2xl border border-red-500/30">
          <div className="flex justify-center">
            <BrandLogo size="md" showSubtitle={true} />
          </div>

          <div className="w-16 h-16 rounded-2xl bg-red-950/40 border border-red-500/40 flex items-center justify-center mx-auto text-red-400">
            <WifiOff className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-black text-white">
              Bağlantı yok, tekrar dene
            </h2>
            <p className="text-sm text-gray-300">
              İnternet bağlantınız koptu veya erişilemiyor. Oturumunuz ve verileriniz korunmaktadır.
            </p>
          </div>

          <button
            onClick={() => {
              if (typeof navigator !== 'undefined' && navigator.onLine) {
                setIsOnline(true);
              } else {
                window.location.reload();
              }
            }}
            className="w-full py-3.5 px-6 rounded-xl bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-black text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-[#5EBE2F]/20 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Tekrar Dene</span>
          </button>
        </div>
      </div>
    );
  }

  // 0.5 KART DİZGİ ORTAK TAKİP LİNKİ — giriş yapılmadan, tek token ile açılır.
  // Müşteri linki kilidi varsa bile dizgi linki önceliklidir.
  if (dizgiToken) {
    return <DizgiTrackingPage token={dizgiToken} />;
  }

  // 1. GERÇEK MÜŞTERİ EKRANI (Link ile giren müşteri: Asla yönetim paneline giremez, menü görmez, geri tuşuyla gidemez)
  if (isDirectCustomer) {
    return (
      <CustomerTrackingPage
        customer={publicTrackDevice}
        isAdminPreview={false}
        onRefresh={() => void refreshPublicTrack()}
      />
    );
  }

  // 2. ADMİN İÇERİDEN ÖNİZLEME (Admin paneli kullanıcısının müşteri ekranını kontrol etmesi için)
  if (adminPreviewDevice) {
    return (
      <CustomerTrackingPage
        customer={adminPreviewDevice}
        isAdminPreview={true}
        onClosePreview={() => setAdminPreviewDevice(null)}
        onRefresh={() => reloadDevices(false)}
      />
    );
  }

  // 2.5 OTURUM GERİ YÜKLEME SPLASH (Supabase oturumu kontrol edilirken kısa bekleme ekranı)
  if (isRestoringSession) {
    return (
      <div className="min-h-screen bg-[#0B132B] text-slate-100 flex items-center justify-center p-4">
        <div className="neon-glow-card max-w-md w-full p-8 rounded-3xl text-center space-y-6 shadow-2xl">
          <div className="flex justify-center">
            <BrandLogo size="md" showSubtitle={true} />
          </div>
          <div className="flex items-center justify-center gap-3 text-sm font-bold text-[#2ED9A0]">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>Oturum kontrol ediliyor...</span>
          </div>
        </div>
      </div>
    );
  }

  // 3. GİRİŞ VE KAYIT KONTROLÜ (Giriş yapılmamışsa Kayıt Ol / Giriş Yap Ekranı)
  if (!user) {
    return (
      <>
        <AuthScreen
          onAuthSuccess={(authenticatedUser, status) => {
            setUser(authenticatedUser);
            setCurrentUser(authenticatedUser);
            if (status === 'approved') {
              showToast(`Hoş geldiniz, ${authenticatedUser.fullName}`, 'success');
            }
          }}
        />
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // 4. YÖNETİCİ ONAYI BEKLEME EKRANI (Onay bekleyen kişi içeri giremez, sayfa yenilense de beklemede kalır)
  if (user.approvalStatus !== 'approved') {
    return (
      <>
        <PendingApprovalScreen
          user={user}
          onApproved={(approvedUser) => {
            setUser(approvedUser);
            setCurrentUser(approvedUser);
            showToast('Yöneticiniz hesabınızı onayladı! Giriş yapıldı.', 'success');
          }}
          onLogout={async () => {
            await signOutSupabase();
            setCurrentUser(null);
            setUser(null);
            showToast('Çıkış yapıldı.', 'info');
          }}
        />
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Dizgi Atölyesi hesabı URL'den başka sekmeye yönlendirilse bile burada kalır.
  const dizgiOnly = isDizgiRole(user.role);
  const visibleTab: ActiveTab = dizgiOnly ? 'dizgi' : activeTab;

  const handleToggleTheme = async () => {
    if (!user) return;
    const nextTheme: UserTheme = userTheme === 'light' ? 'dark' : 'light';

    // 1. Arayüzde anında güncelle
    const updatedUser: AppUser = { ...user, theme: nextTheme };
    setUser(updatedUser);
    setCurrentUser(updatedUser);
    document.documentElement.setAttribute('data-theme', nextTheme);
    showToast(nextTheme === 'light' ? 'Açık / Beyaz tema seçildi.' : 'Koyu / Lacivert tema seçildi.', 'info');

    // 2. Kişinin profiles satırına kalıcı kaydet (Supabase)
    try {
      await saveOwnProfileFields(user.id, { theme: nextTheme });
    } catch (err) {
      console.error('Tema tercihi kaydedilemedi:', err);
      showToast('Tema tercihi veri tabanına kaydedilemedi.', 'error');
    }
  };

  // 5. ONAYLANMIŞ ANA UYGULAMA (TEKNİK SERVİS + SİPARİŞLER, STOK, ONAYLAR vb.)
  return (
    <div
      data-theme={userTheme}
      className={`min-h-screen flex flex-col font-sans transition-colors duration-200 overflow-x-clip ${
        userTheme === 'light' ? 'theme-light bg-[#F1F5F9] text-slate-900' : 'theme-dark bg-[#0B132B] text-slate-100'
      }`}
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 28px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)',
      }}
    >
      <Header
        activeTab={visibleTab}
        onTabChange={(tab) => {
          if (!dizgiOnly) setActiveTab(tab);
        }}
        onOpenNewRecordModal={() => {
          setDeviceToEdit(null);
          setIsRecordModalOpen(true);
        }}
        activeCount={activeRepairsCount}
        newOrdersCount={newOrdersCount}
        currentUser={user}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        pendingApprovalsCount={pendingApprovalsCount}
        theme={userTheme}
        onToggleTheme={handleToggleTheme}
        isDbConnected={isDbConnected}
      />

      {/* Main Content Area */}
      <main className="flex-1 w-full px-3 lg:px-5 pt-4 min-w-0">
        {visibleTab === 'dizgi' && (
          <DizgiPortalPage embedded theme={userTheme} user={user} />
        )}

        {visibleTab === 'panel' && (
          <div className="space-y-4">
            {/* TEKNİK SERVİS bölüm sekmeleri: Servis / Cihaz Takibi / Müşteriler */}
            <nav className="neon-glow-card rounded-2xl px-2 sm:px-4 py-1.5 flex items-center gap-1.5 sm:gap-3 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'servis', label: 'Servis' },
                  { id: 'cihaz_takip', label: 'Cihaz Takibi' },
                  { id: 'musteriler', label: 'Müşteriler' },
                  { id: 'iade_degisim', label: 'İade & Değişim' },
                ] as const
              ).map((section) => {
                const isActive = servisSection === section.id;
                return (
                  <button
                    key={section.id}
                    onClick={() => setServisSection(section.id)}
                    className={`flex items-center gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[#2ED9A0] text-slate-950 font-black shadow-md'
                        : 'ewatt-tab-inactive bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    {section.label}
                  </button>
                );
              })}
            </nav>

            {servisSection === 'servis' && <TeknikServis />}

            {servisSection === 'iade_degisim' && (
              <IadeDegisim currentUserName={user?.fullName || user?.email || null} />
            )}

            {servisSection === 'musteriler' && (
              <Customers
                devices={devices}
                onOpenNewRecordModal={() => {
                  setDeviceToEdit(null);
                  setIsRecordModalOpen(true);
                }}
                onEditDevice={(d) => {
                  setDeviceToEdit(d);
                  setIsRecordModalOpen(true);
                }}
                onDeleteDevice={handleDeleteRecord}
                onOpenCustomerPreview={handleOpenCustomerPreview}
                onOpenReceipt={handleOpenReceipt}
                onOpenCargoModal={setShippingDevice}
                onShowToast={showToast}
                isLoading={isDevicesLoading}
                error={devicesError}
                lastChecked={devicesLastChecked}
                onRefresh={() => reloadDevices(false)}
              />
            )}

            {servisSection === 'cihaz_takip' && (
              <DeviceTracking
                devices={devices}
                onUpdateStatus={handleUpdateStatus}
                onOpenCustomerPreview={handleOpenCustomerPreview}
                onOpenReceipt={handleOpenReceipt}
                onOpenCargoModal={setShippingDevice}
                onShowToast={showToast}
                isLoading={isDevicesLoading}
                error={devicesError}
                lastChecked={devicesLastChecked}
                onRefresh={() => reloadDevices(false)}
                focusDeviceId={focusDeviceId}
                onFocusHandled={handleDeviceFocusHandled}
              />
            )}
          </div>
        )}

        {visibleTab === 'stok' && (
          <StokModule
            currentUser={user}
            onShowToast={showToast}
          />
        )}

        {visibleTab === 'siparisler' && (
          <Siparisler
            currentUser={user}
            onShowToast={showToast}
            onOrderCountChange={setNewOrdersCount}
          />
        )}

        {visibleTab === 'satis' && <SatisPerformansi />}

        {visibleTab === 'onaylar' && (
          <ApprovalManagement
            currentUser={user}
            onShowToast={showToast}
            onPendingCountChange={setPendingApprovalsCount}
            isActive={visibleTab === 'onaylar'}
          />
        )}

        {visibleTab === 'gecmis' && <AuditLog />}
      </main>

      {/* Cihaz Kayıt / Düzenleme Modalı */}
      <CustomerModal
        isOpen={isRecordModalOpen}
        onClose={() => {
          setIsRecordModalOpen(false);
          setDeviceToEdit(null);
        }}
        onSave={handleSaveRecord}
        deviceToEdit={deviceToEdit}
        currentUser={user}
      />

      {/* "Kargoya Ver" / Sevkiyat Modalı - yalnızca Teslime Hazır kayıtlar için açılır */}
      <ShippingModal
        deviceId={shippingDevice ? shippingDevice.id : null}
        deviceLabel={shippingDevice?.fullName}
        deviceTrackingCode={shippingDevice?.trackingCode}
        initialCarrier={shippingDevice?.cargoCompany}
        initialTrackingNumber={shippingDevice?.cargoTrackingNo}
        onClose={() => setShippingDevice(null)}
        onSaved={handleShippingSaved}
      />

      {/* Teknik Servis Teslim Fişi Modalı */}
      <ServiceReceiptModal
        isOpen={!!receiptDevice}
        onClose={() => setReceiptDevice(null)}
        device={receiptDevice}
      />

      {/* Kullanıcı Profil Modalı */}
      <ProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        user={user}
        onUserUpdated={(updated) => {
          setUser(updated);
          setCurrentUser(updated);
        }}
        onLogout={async () => {
          await signOutSupabase();
          setCurrentUser(null);
          setUser(null);
          setIsProfileModalOpen(false);
          showToast('Başarıyla çıkış yapıldı.', 'info');
        }}
        onShowToast={showToast}
      />

      {/* Günün Duası - ilk açılış / yeni oturum karşılama */}
      <GunlukDuaModal userName={user.fullName} theme={userTheme} />

      {/* Toast Notifications */}
      <Toast toasts={toasts} onDismiss={dismissToast} />

      {/* Footer */}
      <footer className="bg-[#0e1b33] border-t border-[#2D9CDB]/30 text-gray-400 py-3 px-3 lg:px-5 mt-auto">
        <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo size="sm" showSubtitle={false} />
            <CorporateTitle variant="footer" className="min-w-0 flex-1" />
          </div>

          <div className="flex items-center gap-4">
            {/* Görsel olarak gizli; Supabase bağlantı durumu artık üst sekmelerdeki noktalarda gösterilir. */}
            <span className="hidden items-center gap-1.5 text-[#2ED9A0] font-bold">
              <span className="w-2 h-2 rounded-full bg-[#2ED9A0] animate-pulse"></span>
              <span>Supabase Canlı Veri Tabanı Bağlı</span>
            </span>
            <span className="hidden text-gray-600">|</span>
            <span className="text-gray-400">Kalıcı Oturum</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
