import { featureModules } from '@daybook/features';
import type { RouteObject } from 'react-router';
import { AppShell } from './shell/AppShell';
import { NotFoundPage } from './shell/NotFoundPage';
import { RouteFallback } from './shell/RouteFallback';

/** Route data the shell reads from the matched route. */
export interface RouteHandle {
  /** Full-screen on phones: no top bar or bottom tab bar. */
  readonly immersive?: boolean;
}

/** Route table built from the feature registry: one lazily loaded route per page. */
export const routes: RouteObject[] = [
  {
    path: '/',
    Component: AppShell,
    HydrateFallback: RouteFallback,
    children: [
      ...featureModules.flatMap((feature): RouteObject[] => [
        {
          ...(feature.path === '/' ? { index: true } : { path: feature.path.slice(1) }),
          lazy: async () => ({ Component: (await feature.loadPage()).default }),
        },
        ...(feature.pages ?? []).map((page): RouteObject => ({
          path: `${feature.path.slice(1)}/${page.path}`,
          handle: { immersive: page.immersive ?? false } satisfies RouteHandle,
          lazy: async () => ({ Component: (await page.loadPage()).default }),
        })),
      ]),
      { path: '*', Component: NotFoundPage },
    ],
  },
];
