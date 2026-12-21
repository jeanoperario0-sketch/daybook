import { createApplicationServices } from '@daybook/application';
import { createPlatformAdapters, currentPlatform, type PlatformInfo } from '@daybook/platform';
import type { AppEnvironment } from './app-environment-context';

/** Builds the app's services and platform adapters. Called once in main.tsx. */
export const createAppEnvironment = (
  platform: PlatformInfo = currentPlatform(),
): AppEnvironment => ({
  services: createApplicationServices(),
  adapters: createPlatformAdapters(platform),
});

/** Exposes the platform to CSS, for example `[data-platform='android']`. */
export const markPlatform = (root: HTMLElement, platform: PlatformInfo): void => {
  root.dataset['platform'] = platform.kind;
  root.dataset['installed'] = String(platform.isInstalledPwa);
};
