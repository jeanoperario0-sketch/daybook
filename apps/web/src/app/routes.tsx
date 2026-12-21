import { featureModules } from '@daybook/features';
import type { RouteObject } from 'react-router';
import { AppShell } from './shell/AppShell';
import { NotFoundPage } from './shell/NotFoundPage';
import { RouteFallback } from './shell/RouteFallback';

/** Route table built from the feature registry: one lazily loaded route per feature module. */
export const routes: RouteObject[] = [
  {
    path: '/',
    Component: AppShell,
    HydrateFallback: RouteFallback,
    children: [
      ...featureModules.map((feature): RouteObject => ({
        ...(feature.path === '/' ? { index: true } : { path: feature.path.slice(1) }),
        lazy: async () => ({ Component: (await feature.loadPage()).default }),
      })),
      { path: '*', Component: NotFoundPage },
    ],
  },
];
