import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Permanent: Android updates only an app with the same id and signing key.
  // Derived from the GitHub account that publishes Daybook.
  appId: 'io.github.jeanoperario0_sketch.daybook',
  appName: 'Daybook',
  webDir: 'dist',
  // Bookcloth behind the WebView while the page loads, matching the launch screen.
  backgroundColor: '#1e3b3f',
  android: {
    // Keep the WebView from loading anything over plain HTTP.
    allowMixedContent: false,
  },
};

export default config;
