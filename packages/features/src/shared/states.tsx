import { Button, cn } from '@daybook/ui';
import type { ReactNode } from 'react';
import { InkArt, type InkArtName } from './delight';

/** Placeholder lines while content loads. Hidden from assistive tech; the region is marked busy instead. */
export function LoadingLines({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden className={cn('grid gap-3', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <div
          key={index}
          className="h-14 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
          style={{ opacity: 1 - index * 0.2 }}
        />
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-destructive/40 p-5">
      <p className="text-foreground">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** An empty page. With `art`, a small ink drawing sketches itself above the title. */
export function EmptyState({
  title,
  art,
  children,
}: {
  title: string;
  art?: InkArtName;
  children?: ReactNode;
}) {
  if (!art) {
    return (
      <div className="rounded-lg border border-dashed p-6">
        <p className="font-bold">{title}</p>
        {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center rounded-lg border border-dashed px-6 py-8 text-center">
      <InkArt name={art} />
      <p className="mt-3 font-display text-xl">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
