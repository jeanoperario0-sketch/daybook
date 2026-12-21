import { createApplicationServices } from '@daybook/application';
import { createPlatformAdapters } from '@daybook/platform';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AppProvider } from '../app/AppContext';
import { routes } from '../app/routes';

/** Renders the whole app at a URL, with an in-memory router, and waits for the first page. */
export async function renderApp(initialPath = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  const environment = {
    services: createApplicationServices(),
    adapters: createPlatformAdapters({ kind: 'web', isNative: false, isInstalledPwa: false }),
  };
  const view = render(
    <AppProvider value={environment}>
      <RouterProvider router={router} />
    </AppProvider>,
  );
  await screen.findByRole('main');
  return { ...view, router };
}
