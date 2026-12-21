import { createTestSecurity } from '@daybook/application/testing';
import { SecurityGate } from '@daybook/features';
import { createPlatformAdapters } from '@daybook/platform';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AppProvider } from '../app/AppContext';
import { assembleEnvironment } from '../app/environment';
import { routes } from '../app/routes';

export const TEST_PIN = '482915';

export type StartState = 'new' | 'locked' | 'unlocked';

/**
 * Renders the whole app (security gate included) at a URL, with an in-memory
 * router and the real web security stack on in-memory storage.
 */
export async function renderApp(initialPath = '/', { start = 'unlocked' as StartState } = {}) {
  const security = createTestSecurity();
  let recoveryKey: string | null = null;

  if (start !== 'new') {
    // Prepare a set-up daybook with a separate service, as a previous session would have.
    const previous = assembleEnvironment(
      createPlatformAdapters(
        { kind: 'web', isNative: false, isInstalledPwa: false },
        { security: withSecureScreen(security.support()) },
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
      { security: withSecureScreen(security.support()) },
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
  return { ...view, router, lock, services: environment.services, security, recoveryKey };
}

const withSecureScreen = (support: ReturnType<ReturnType<typeof createTestSecurity>['support']>) =>
  support.supported
    ? ({
        supported: true,
        adapters: { ...support.adapters, setSecureScreen: async () => undefined },
      } as const)
    : support;
