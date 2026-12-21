import '@fontsource/young-serif/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './styles/index.css';

import { SecurityGate } from '@daybook/features';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AppProvider } from './app/AppContext';
import { createAppEnvironment, markPlatform } from './app/environment';
import { routes } from './app/routes';
import { registerServiceWorker } from './pwa/register';
import { UpdateNotice } from './pwa/UpdateNotice';

const environment = createAppEnvironment();
markPlatform(document.documentElement, environment.adapters.platform);

// Routes are written from the site's folder: `/daybook/journal` on GitHub Pages is `/journal` here.
const router = createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element in index.html.');

createRoot(container).render(
  <StrictMode>
    <AppProvider value={environment}>
      <SecurityGate>
        <RouterProvider router={router} />
      </SecurityGate>
      <UpdateNotice />
    </AppProvider>
  </StrictMode>,
);

// The app always starts locked. start() only checks whether a PIN is set up.
void environment.services.lock.start().catch(() => undefined);
void registerServiceWorker(environment.adapters.platform, environment.services.lock);
