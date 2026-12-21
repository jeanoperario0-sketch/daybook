import {
  featureGroupLabels,
  featuresInGroup,
  useServices,
  type FeatureGroup,
} from '@daybook/features';
import { cn } from '@daybook/ui';
import { Lock, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';
import { Ribbon } from './Ribbon';

const sections: readonly FeatureGroup[] = ['days', 'lists', 'tracking'];

function SidebarLink({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        cn(
          'relative flex h-10 items-center gap-3 rounded-md px-3 text-sidebar-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-sidebar-ribbon',
          isActive && 'bg-sidebar-accent font-bold text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className="size-[1.125rem] shrink-0" aria-hidden />
          <span>{label}</span>
          {isActive && (
            <Ribbon className="top-0 right-3 h-[calc(100%+0.4rem)] w-2.5 bg-sidebar-ribbon" />
          )}
        </>
      )}
    </NavLink>
  );
}

/** Desktop and tablet navigation: the bookcloth cover down the left edge. */
export function Sidebar() {
  const [settings] = featuresInGroup('system');
  const { lock } = useServices().app;

  return (
    <aside className="fixed inset-y-0 left-0 hidden w-sidebar flex-col bg-sidebar text-sidebar-foreground md:flex">
      <div className="px-6 pt-7 pb-6">
        <span className="font-display text-[1.75rem] leading-none text-white">Daybook</span>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 pb-6">
        {sections.map((group) => (
          <div key={group}>
            <h2 className="px-3 pb-2 font-mono text-[0.6875rem] tracking-[0.18em] text-sidebar-muted-foreground uppercase">
              {featureGroupLabels[group]}
            </h2>
            <ul className="grid gap-0.5">
              {featuresInGroup(group).map((feature) => (
                <li key={feature.id}>
                  <SidebarLink to={feature.path} label={feature.title} icon={feature.icon} />
                </li>
              ))}
            </ul>
          </div>
        ))}

        {settings && (
          <div className="mt-auto grid gap-0.5 border-t border-white/10 pt-4">
            <SidebarLink to={settings.path} label={settings.title} icon={settings.icon} />
            <button
              type="button"
              onClick={() => void lock.lock('manual')}
              className="flex h-10 items-center gap-3 rounded-md px-3 text-sidebar-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-sidebar-ribbon"
            >
              <Lock className="size-[1.125rem] shrink-0" aria-hidden />
              Lock Daybook
            </button>
          </div>
        )}
      </nav>
    </aside>
  );
}
