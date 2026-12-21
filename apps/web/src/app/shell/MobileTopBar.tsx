const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

/** Phone header: wordmark and today's date. */
export function MobileTopBar({ today }: { today: Date }) {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur md:hidden">
      <span className="font-display text-xl">Daybook</span>
      <time
        dateTime={today.toISOString().slice(0, 10)}
        className="font-mono text-xs text-muted-foreground"
      >
        {shortDate.format(today)}
      </time>
    </header>
  );
}
