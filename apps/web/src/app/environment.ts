import { createApplicationServices, type LockServiceSupport } from '@daybook/application';
import { systemClock } from '@daybook/core';
import {
  CURRENT_SCHEMA_VERSION,
  createPlatformAdapters,
  currentPlatform,
  type PlatformAdapters,
  type PlatformInfo,
} from '@daybook/platform';
import type { AppEnvironment } from './app-environment-context';
import { createAppearanceControl } from './appearance';
import type { AppearanceControl } from '@daybook/features';

const lockSupport = (adapters: PlatformAdapters): LockServiceSupport =>
  adapters.security.supported
    ? {
        supported: true,
        adapters: {
          vault: adapters.security.adapters.vault,
          database: adapters.security.adapters.database,
        },
      }
    : { supported: false, reason: adapters.security.reason };

/** Builds services from platform adapters. Exported for tests, which pass their own adapters. */
export const assembleEnvironment = (
  adapters: PlatformAdapters,
  appearance: AppearanceControl = createAppearanceControl(),
): AppEnvironment => {
  const services = createApplicationServices({
    clock: systemClock,
    security: lockSupport(adapters),
    // Attachments are only offered where the database itself is encrypted.
    media: adapters.security.supported ? adapters.media.support : null,
    appVersion: import.meta.env.APP_VERSION ?? '0.0.0-dev',
    // Automatic backups are encrypted like manual ones, so they need the encrypted database too.
    backupFolder: adapters.security.supported ? adapters.media.backupFolder : null,
  });
  return {
    services,
    adapters,
    features: {
      app: services,
      appearance,
      media: {
        nativePhotos: adapters.media.nativePhotos,
        persistence: adapters.media.persistence,
        saveFile: adapters.media.saveFile,
      },
      about: {
        version: import.meta.env.APP_VERSION ?? '0.0.0-dev',
        build: import.meta.env.APP_BUILD ?? 0,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        runtime: adapters.platform.isNative
          ? 'android'
          : adapters.platform.isInstalledPwa
            ? 'installed-web-app'
            : 'browser',
      },
      setSecureScreen: adapters.security.supported
        ? adapters.security.adapters.setSecureScreen
        : async () => undefined,
    },
  };
};

/** Builds the app's services and platform adapters. Called once in main.tsx. */
export const createAppEnvironment = (platform: PlatformInfo = currentPlatform()): AppEnvironment =>
  assembleEnvironment(createPlatformAdapters(platform));

/** Exposes the platform to CSS, for example `[data-platform='android']`. */
export const markPlatform = (root: HTMLElement, platform: PlatformInfo): void => {
  root.dataset['platform'] = platform.kind;
  root.dataset['installed'] = String(platform.isInstalledPwa);
};
