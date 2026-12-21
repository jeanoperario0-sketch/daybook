import type { PlatformInfo } from '@daybook/platform';

/**
 * Registers the service worker for offline use and installability.
 * Skipped in the native Android shell, which ships its files inside the app.
 */
export const registerServiceWorker = async (platform: PlatformInfo): Promise<void> => {
  if (platform.isNative || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');
  registerSW({ immediate: true });
};
