import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ewatt.portal',
  appName: 'EWATT',
  webDir: 'dist',
  // ÖNEMLİ: server.url tanımlanmamalıdır!
  // Uzak URL yüklendiğinde APK, paket içindeki dist/ klasörünü ve cordova.js
  // köprüsünü kullanmaz; onesignal-cordova-plugin yüklenmez ve Android bildirim
  // izin penceresi hiç açılmaz. Yerel dist/ kullanıldığında Cordova/OneSignal
  // native köprüsü açık olur ve POST_NOTIFICATIONS izni istenebilir.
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
