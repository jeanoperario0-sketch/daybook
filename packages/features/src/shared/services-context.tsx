import type { ApplicationServices, LockSnapshot } from '@daybook/application';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';

export type Appearance = 'system' | 'light' | 'dark';

/** Light, dark or follow the device. Stored on the device, outside the encrypted database, so it applies on the lock screen too. */
export interface AppearanceControl {
  get(): Appearance;
  set(value: Appearance): void;
  subscribe(listener: () => void): () => void;
}

/** What feature UI may use. It never contains keys: only services and their safe snapshots. */
export interface FeatureServices {
  readonly app: ApplicationServices;
  /** Blocks screenshots while sensitive screens are visible (Android). */
  readonly setSecureScreen: (enabled: boolean) => Promise<void>;
  readonly appearance: AppearanceControl;
}

const ServicesContext = createContext<FeatureServices | null>(null);

export function ServicesProvider({
  value,
  children,
}: {
  value: FeatureServices;
  children: ReactNode;
}) {
  return <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useServices(): FeatureServices {
  const value = useContext(ServicesContext);
  if (!value) throw new Error('useServices must be used inside <ServicesProvider>.');
  return value;
}

/** Current lock state; re-renders on every change. */
// eslint-disable-next-line react-refresh/only-export-components
export function useLockSnapshot(): LockSnapshot {
  const { lock } = useServices().app;
  return useSyncExternalStore(lock.subscribe, lock.getSnapshot);
}
