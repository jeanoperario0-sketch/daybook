import { Capacitor } from '@capacitor/core';

/** Where the app runs. `web` covers both a browser tab and an installed PWA. */
export type PlatformKind = 'web' | 'android' | 'ios';

export interface PlatformInfo {
  readonly kind: PlatformKind;
  /** True inside the Capacitor native shell. */
  readonly isNative: boolean;
  /** True when the web build runs as an installed PWA (standalone window). */
  readonly isInstalledPwa: boolean;
}

/** Inputs for detection, injectable so tests can simulate each platform. */
export interface DetectionEnvironment {
  readonly capacitorPlatform: string;
  readonly matchMedia?: (query: string) => { matches: boolean };
  readonly navigatorStandalone?: boolean;
}

const normalizeKind = (value: string): PlatformKind =>
  value === 'android' || value === 'ios' ? value : 'web';

export const detectPlatform = (environment: DetectionEnvironment): PlatformInfo => {
  const kind = normalizeKind(environment.capacitorPlatform);
  const isNative = kind !== 'web';
  const standaloneQuery = environment.matchMedia?.('(display-mode: standalone)').matches ?? false;
  return {
    kind,
    isNative,
    isInstalledPwa: !isNative && (standaloneQuery || environment.navigatorStandalone === true),
  };
};

/** Detects the platform of the running app. */
export const currentPlatform = (): PlatformInfo =>
  detectPlatform({
    capacitorPlatform: Capacitor.getPlatform(),
    ...(typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? { matchMedia: (query: string) => window.matchMedia(query) }
      : {}),
    ...(typeof navigator !== 'undefined' && 'standalone' in navigator
      ? { navigatorStandalone: Boolean((navigator as { standalone?: unknown }).standalone) }
      : {}),
  });
