import { featureForPath, featureModules } from '@daybook/features';
import { cn, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@daybook/ui';
import { Ellipsis } from 'lucide-react';
import { NavLink, useLocation } from 'react-router';
import { useShellStore } from '../state/shell-store';
import { Ribbon } from './Ribbon';

const tabs = featureModules.filter((feature) => feature.mobileTab);
const moreFeatures = featureModules.filter((feature) => !feature.mobileTab);

const tabClass =
  'relative flex h-full flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] text-muted-foreground transition-colors';

const ribbonClass = 'top-0 left-1/2 h-3.5 w-5 -translate-x-1/2 bg-primary';

/** Phone navigation: four tabs and a "More" sheet for the remaining areas. */
export function MobileTabBar() {
  const { pathname } = useLocation();
  const moreOpen = useShellStore((state) => state.moreOpen);
  const setMoreOpen = useShellStore((state) => state.setMoreOpen);
  const current = featureForPath(pathname);
  const moreActive = current !== undefined && !current.mobileTab;

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="flex h-tabbar">
          {tabs.map(({ id, path, title, icon: Icon }) => (
            <li key={id} className="flex flex-1">
              <NavLink
                to={path}
                end={path === '/'}
                className={({ isActive }) => cn(tabClass, isActive && 'font-bold text-primary')}
              >
                {({ isActive }) => (
                  <>
                    {isActive && <Ribbon className={ribbonClass} />}
                    <Icon className="size-5" aria-hidden />
                    {title}
                  </>
                )}
              </NavLink>
            </li>
          ))}
          <li className="flex flex-1">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-current={moreActive ? 'page' : undefined}
              onClick={() => setMoreOpen(true)}
              className={cn(tabClass, moreActive && 'font-bold text-primary')}
            >
              {moreActive && <Ribbon className={ribbonClass} />}
              <Ellipsis className="size-5" aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>More</SheetTitle>
            <SheetDescription className="sr-only">Other areas of your daybook</SheetDescription>
          </SheetHeader>
          <ul className="grid grid-cols-1 gap-1 px-3">
            {moreFeatures.map(({ id, path, title, summary, icon: Icon }) => (
              <li key={id}>
                <NavLink
                  to={path}
                  onClick={() => setMoreOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-4 rounded-lg px-3 py-3 hover:bg-accent',
                      isActive && 'bg-accent',
                    )
                  }
                >
                  <Icon className="size-5 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-bold">{title}</span>
                    <span className="block truncate text-sm text-muted-foreground">{summary}</span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
