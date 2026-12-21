import type { Appearance, AppearanceControl } from '@daybook/features';

/** Same key the boot script in index.html reads before first paint. */
export const APPEARANCE_KEY = 'daybook:appearance';

const isAppearance = (value: unknown): value is Appearance =>
  value === 'system' || value === 'light' || value === 'dark';

/**
 * Light or dark theme on <html data-theme>. Kept in localStorage (not the
 * encrypted database) so the lock screen uses it before anything is unlocked.
 */
export const createAppearanceControl = (
  root: HTMLElement = document.documentElement,
): AppearanceControl => {
  const listeners = new Set<() => void>();
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const read = (): Appearance => {
    try {
      const stored = window.localStorage.getItem(APPEARANCE_KEY);
      return isAppearance(stored) ? stored : 'system';
    } catch {
      return 'system';
    }
  };
  let current = read();
  const apply = () => {
    const dark = current === 'dark' || (current === 'system' && media.matches);
    root.dataset['theme'] = dark ? 'dark' : 'light';
  };
  media.addEventListener?.('change', apply);
  apply();
  return {
    get: () => current,
    set: (value) => {
      current = value;
      try {
        window.localStorage.setItem(APPEARANCE_KEY, value);
      } catch {
        // Storage blocked: the choice lasts for this session only.
      }
      apply();
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
