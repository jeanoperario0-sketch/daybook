import { Button } from '@daybook/ui';
import { useSyncExternalStore } from 'react';
import { updateState } from './update-state';

/**
 * A slip that drops from the top edge when a new version is ready while
 * Daybook is unlocked, with the bookmark ribbon from the cover. The update
 * installs by itself once Daybook locks; this offers to do it sooner.
 */
export function UpdateNotice() {
  const visible = useSyncExternalStore(updateState.subscribe, updateState.visible);
  if (!visible) return null;

  return (
    <section
      aria-labelledby="update-title"
      className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-50 mx-auto max-w-md overflow-hidden rounded-lg bg-sidebar py-4 pr-4 pl-12 text-sidebar-foreground shadow-lg"
    >
      <span
        aria-hidden
        className="absolute top-0 left-4 h-10 w-4 bg-sidebar-ribbon ribbon-notch motion-safe:animate-ribbon-drop"
      />
      <h2 id="update-title" className="font-display text-lg leading-snug text-white">
        A new version of Daybook is ready
      </h2>
      <p className="mt-1 text-sm text-sidebar-muted-foreground">
        It installs by itself the next time Daybook locks. Install it now if you like: everything
        you have saved stays as it is, and Daybook asks for your PIN again.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          className="bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90"
          onClick={() => void updateState.reload()}
        >
          Install now
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-white"
          onClick={() => updateState.later()}
        >
          Later
        </Button>
      </div>
    </section>
  );
}
