import { useCallback, useSyncExternalStore } from 'react';

// Rounded up, so a countdown never shows more time than is left.
const wholeSecond = () => Math.ceil(Date.now() / 1000) * 1000;

/**
 * Current time to the second, re-rendering every second while `active`.
 * Reads the clock on every render, so a countdown that starts later is never stale.
 */
export function useNow(active: boolean): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!active) return () => undefined;
      const id = setInterval(onChange, 250);
      return () => clearInterval(id);
    },
    [active],
  );
  return useSyncExternalStore(subscribe, wholeSecond);
}

/** Lets React paint (for example a "Checking…" state) before CPU-heavy key derivation starts. */
export const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 16));
