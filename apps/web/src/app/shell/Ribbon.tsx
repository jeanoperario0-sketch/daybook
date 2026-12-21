import { cn } from '@daybook/ui';

/**
 * The bookmark ribbon that marks the current page. Daybook's signature mark:
 * use it only for "you are here" in navigation.
 */
export function Ribbon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      data-testid="ribbon"
      className={cn('pointer-events-none absolute animate-ribbon-drop ribbon-notch', className)}
    />
  );
}
