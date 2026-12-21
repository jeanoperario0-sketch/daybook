import { createTestSecurity } from '@daybook/application/testing';
import { SecurityGate } from '@daybook/features';
import { ImageDecodeError, type ImageProcessor } from '@daybook/core';
import { createPlatformAdapters, type MediaAdapters } from '@daybook/platform';
import { createMemoryBlobStore } from '@daybook/storage';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AppProvider } from '../app/AppContext';
import { assembleEnvironment } from '../app/environment';
import { routes } from '../app/routes';

export const TEST_PIN = '482915';

export type StartState = 'new' | 'locked' | 'unlocked';

/** jsdom has no canvas: "re-encodes" a photo by passing its bytes through, and refuses `undecodable`. */
export const fakeImages: ImageProcessor = {
  process: async (input) => {
    if (new TextDecoder().decode(input).includes('undecodable')) throw new ImageDecodeError();
    return {
      photo: { bytes: input, type: 'image/jpeg', width: 1600, height: 1200 },
      thumbnail: { bytes: input.slice(0, 64), type: 'image/jpeg', width: 480, height: 360 },
    };
  },
};

/** In-memory attachment storage shared by every service built in one test, like a device's disk. */
export const createTestMedia = (backupFolder: MediaAdapters['backupFolder'] = null) => {
  const files = createMemoryBlobStore();
  const saved: { name: string; bytes: Uint8Array; type: string }[] = [];
  let persisted = false;
  const adapters: MediaAdapters = {
    support: { files, images: fakeImages },
    persistence: {
      kind: 'browser',
      persisted: async () => persisted,
      request: async () => (persisted = true),
      estimate: async () => ({ usage: 2_000_000, quota: 500_000_000 }),
    },
    nativePhotos: null,
    saveFile: async (name, bytes, type) => {
      saved.push({ name, bytes, type });
      return 'saved';
    },
    backupFolder,
  };
  return { adapters, files: files.files, store: files, saved };
};

/**
 * Renders the whole app (security gate included) at a URL, with an in-memory
 * router and the real web security stack on in-memory storage.
 */
export async function renderApp(
  initialPath = '/',
  { start = 'unlocked' as StartState, backupFolder = null as MediaAdapters['backupFolder'] } = {},
) {
  const security = createTestSecurity();
  const media = createTestMedia(backupFolder);
  let recoveryKey: string | null = null;

  if (start !== 'new') {
    // Prepare a set-up daybook with a separate service, as a previous session would have.
    const previous = assembleEnvironment(
      createPlatformAdapters(
        { kind: 'web', isNative: false, isInstalledPwa: false },
        { security: withSecureScreen(security.support()), media: media.adapters },
      ),
    ).services.lock;
    await previous.start();
    const setup = await previous.setupPin(TEST_PIN);
    if (!setup.ok) throw new Error('Test setup failed.');
    recoveryKey = setup.recoveryKey;
    await previous.markRecoveryKeyVerified();
    await previous.lock();
  }

  const environment = assembleEnvironment(
    createPlatformAdapters(
      { kind: 'web', isNative: false, isInstalledPwa: false },
      { security: withSecureScreen(security.support()), media: media.adapters },
    ),
  );
  const lock = environment.services.lock;
  await lock.start();
  if (start === 'unlocked') {
    const result = await lock.unlock(TEST_PIN);
    if (!result.ok) throw new Error('Test unlock failed.');
  }

  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  const view = render(
    <AppProvider value={environment}>
      <SecurityGate>
        <RouterProvider router={router} />
      </SecurityGate>
    </AppProvider>,
  );
  await screen.findByRole('main');
  return { ...view, router, lock, services: environment.services, security, media, recoveryKey };
}

const withSecureScreen = (support: ReturnType<ReturnType<typeof createTestSecurity>['support']>) =>
  support.supported
    ? ({
        supported: true,
        adapters: { ...support.adapters, setSecureScreen: async () => undefined },
      } as const)
    : support;
