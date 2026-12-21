import { Button, cn } from '@daybook/ui';
import type { ReactNode } from 'react';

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

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed p-6">
      <p className="font-bold">{title}</p>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}
