import type { ApplicationServices, LockSnapshot } from '@daybook/application';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';

export type Appearance = 'system' | 'light' | 'dark';

/** Light, dark or follow the device. Stored on the device, outside the encrypted database, so it applies on the lock screen too. */
export interface AppearanceControl {
  get(): Appearance;
  set(value: Appearance): void;
  subscribe(listener: () => void): () => void;
}

/** Platform media abilities the screens use. Never exposes file locations. */
export interface FeatureMedia {
  /** Android: the device's camera and photo picker. Null in browsers, which use file inputs and getUserMedia. */
  readonly nativePhotos: {
    take(): Promise<Uint8Array | null>;
    choose(): Promise<Uint8Array[]>;
  } | null;
  readonly persistence: {
    readonly kind: 'browser' | 'app-private';
    persisted(): Promise<boolean | null>;
    request(): Promise<boolean>;
    estimate(): Promise<{ usage: number; quota: number } | null>;
  };
  /** Saves an exported file where the person chooses (download, or Android's file picker). */
  readonly saveFile: (
    name: string,
    bytes: Uint8Array,
    type: string,
  ) => Promise<'saved' | 'cancelled'>;
}

/** Which Daybook this is, for Settings and for support questions. */
export interface AboutInfo {
  /** Semantic version, for example 1.0.0. */
  readonly version: string;
  /** Increases with every release; the Android version code. */
  readonly build: number;
  /** The database structure this version writes. */
  readonly schemaVersion: number;
  readonly runtime: 'android' | 'installed-web-app' | 'browser';
}

/** What feature UI may use. It never contains keys: only services and their safe snapshots. */
export interface FeatureServices {
  readonly app: ApplicationServices;
  /** Blocks screenshots while sensitive screens are visible (Android). */
  readonly setSecureScreen: (enabled: boolean) => Promise<void>;
  readonly appearance: AppearanceControl;
  readonly media: FeatureMedia;
  readonly about: AboutInfo;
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
