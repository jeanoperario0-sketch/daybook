import { systemClock } from '@daybook/core';
import { featureForPath } from '@daybook/features';
import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react';
import { Outlet, useLocation, useMatches } from 'react-router';
import { cn } from '@daybook/ui';
import type { RouteHandle } from '../routes';
import { MobileTabBar } from './MobileTabBar';
import { MobileTopBar } from './MobileTopBar';
import { RouteFallback } from './RouteFallback';
import { Sidebar } from './Sidebar';

/** Page title and focus follow navigation, so screen reader users hear the new page. */
function useRouteAnnouncements(main: RefObject<HTMLElement | null>) {
  const { pathname } = useLocation();
  const firstRender = useRef(true);

  useEffect(() => {
    const feature = featureForPath(pathname);
    document.title = feature ? `${feature.title} · Daybook` : 'Page not found · Daybook';
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [pathname, main]);
}

export function AppShell() {
  const main = useRef<HTMLElement>(null);
  const today = useMemo(() => systemClock.now(), []);
  useRouteAnnouncements(main);
  const immersive = useMatches().some(
    (match) => (match.handle as RouteHandle | undefined)?.immersive,
  );
  // Read by overlays mounted outside the shell, such as the toast region.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-immersive', immersive);
    return () => document.documentElement.removeAttribute('data-immersive');
  }, [immersive]);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Sidebar />
      {!immersive && <MobileTopBar today={today} />}
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={cn(
          'px-5 outline-none md:pt-14 md:pr-10 md:pb-14 md:pl-[calc(var(--spacing-sidebar)+2.5rem)]',
          immersive
            ? 'pt-[env(safe-area-inset-top)] pb-0'
            : 'pt-8 pb-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+2rem)]',
        )}
      >
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </main>
      {!immersive && <MobileTabBar />}
    </div>
  );
}
