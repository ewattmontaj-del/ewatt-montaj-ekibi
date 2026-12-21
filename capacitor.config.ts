import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ewatt.portal',
  appName: 'EWATT',
  webDir: 'dist',
  server: {
    url: 'https://ewattmontaj-del.github.io/ewatt-montaj-ekibi/',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0B132B',
  },
};

export default config;
