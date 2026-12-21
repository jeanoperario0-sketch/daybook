import { useServices } from '@daybook/features';
import { Lock } from 'lucide-react';

const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** Phone header: wordmark, today's date and the lock button. */
export function MobileTopBar({ today }: { today: Date }) {
  const { lock } = useServices().app;
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 pt-[max(0.75rem,env(safe-area-inset-top))] pr-2 pb-3 pl-5 backdrop-blur md:hidden">
      <span className="font-display text-xl">Daybook</span>
      <div className="flex items-center gap-1">
        <time
          dateTime={today.toISOString().slice(0, 10)}
          className="font-mono text-xs text-muted-foreground"
        >
          {shortDate.format(today)}
        </time>
        <button
          type="button"
          onClick={() => void lock.lock('manual')}
          className="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Lock className="size-5" aria-hidden />
          <span className="sr-only">Lock Daybook</span>
        </button>
      </div>
    </header>
  );
}
