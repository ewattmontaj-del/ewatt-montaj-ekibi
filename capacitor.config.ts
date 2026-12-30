import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ewatt.portal',
  appName: 'EWATT',
  webDir: 'dist',
  // Canlı Vercel adresi: uygulama açıldığında güncel web içeriği yüklenir.
  // Böylece web tarafındaki güncellemeler için yeni APK indirmek gerekmez.
  // Capacitor native köprüsü (OneSignal/Cordova pluginleri dahil) remote URL ile de çalışır;
  // allowNavigation ile bu domain içi gezinmeler native shell içinde kalır.
  server: {
    url: 'https://ewatt-stk-mfg-srv.vercel.app',
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: ['ewatt-stk-mfg-srv.vercel.app'],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0B132B',
  },
};

export default config;
