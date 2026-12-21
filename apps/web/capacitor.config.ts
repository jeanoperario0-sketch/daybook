import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Change appId to a reverse-domain name you own before the first store release.
  appId: 'com.daybook.app',
  appName: 'Daybook',
  webDir: 'dist',
  android: {
    // Keep the WebView from loading anything over plain HTTP.
    allowMixedContent: false,
  },
};

export default config;
