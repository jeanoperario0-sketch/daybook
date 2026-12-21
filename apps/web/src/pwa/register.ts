import type { PlatformInfo } from '@daybook/platform';
import { updateState } from './update-state';

/** How often an open Daybook asks whether a new version has been published. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Registers the service worker for offline use and installability.
 * Skipped in the native Android shell, which ships its files inside the app.
 *
 * Updates are never applied under an open page: a new version downloads in the
 * background and waits. Daybook then offers to reload (see UpdateNotice), or the
 * new version starts the next time every Daybook window has been closed.
 */
export const registerServiceWorker = async (platform: PlatformInfo): Promise<void> => {
  if (platform.isNative || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');
  const updateServiceWorker = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateState.offer(() => updateServiceWorker(true));
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setInterval(() => {
        // Offline or a failed check: try again at the next interval.
        if (navigator.onLine) void registration.update().catch(() => undefined);
      }, UPDATE_CHECK_MS);
    },
  });
};
