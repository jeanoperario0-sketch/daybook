import type { PlatformInfo } from '@daybook/platform';
import { updateState } from './update-state';

/** How often an open Daybook asks whether a new version has been published. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/** The part of the lock service that decides when an update can install. */
export interface LockState {
  subscribe(listener: () => void): () => void;
  getSnapshot(): { readonly status: string };
}

/**
 * Registers the service worker for offline use and installability.
 * Skipped in the native Android shell, which ships its files inside the app.
 *
 * Updates install by themselves, but never under someone's work: a new version
 * downloads in the background and starts as soon as Daybook is locked (by hand,
 * after the idle time, or when it is opened next). While it is unlocked, the
 * update notice offers to install it straight away.
 */
export const registerServiceWorker = async (
  platform: PlatformInfo,
  lock: LockState,
): Promise<void> => {
  if (platform.isNative || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const { registerSW } = await import('virtual:pwa-register');

  let installing = false;
  const install = async () => {
    if (installing) return;
    installing = true;
    // Reload once the new version controls the page. Workbox's own reload misses an
    // update found by a later check, so listen for the change directly.
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
      once: true,
    });
    await updateServiceWorker(false);
  };
  // Locked means nothing is open for editing and everything is saved.
  const installWhenLocked = () => {
    if (lock.getSnapshot().status === 'locked') void install();
  };

  const updateServiceWorker = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateState.offer(install);
      installWhenLocked();
      lock.subscribe(installWhenLocked);
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        // Offline or a failed check: try again later.
        if (navigator.onLine) void registration.update().catch(() => undefined);
      };
      setInterval(check, UPDATE_CHECK_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });
};
