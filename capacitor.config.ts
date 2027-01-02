import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ewatt.portal',
  appName: 'EWATT',
  webDir: 'dist',
  // NOT: server.url (uzak URL) kaldırıldı.
  // Uzak URL ile açıldığında cordova.js / OneSignal native plugin köprüsü
  // güvenilir şekilde yüklenemeyebiliyor ve Android FCM token kaydı yapılmadığı
  // için uygulama kapalıyken push bildirimleri düşmüyordu.
  // Yerel dist/ paketi kullanılarak native OneSignal + FCM arka plan bildirimi
  // garanti edilir. Web güncellemeleri için yeni APK/EXE üretilmelidir.
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0B132B',
  },
};

export default config;
