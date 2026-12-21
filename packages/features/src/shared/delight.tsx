import { cn } from '@daybook/ui';

/*
 * Small moments of delight, drawn as if in ink: ticks that draw themselves,
 * a pen stroke through finished things, line drawings on empty pages, and a
 * stamp when a habit reaches a milestone. One setting turns them all off; the
 * device's "reduce motion" setting stills the movement either way (see the
 * ink utilities in the app's stylesheet).
 */

/** A tick drawn by pen. It draws itself when `done` turns on, and is erased when it turns off. */
export function InkTick({ done, className }: { done: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      className={cn('ink-tick', className)}
      data-done={done}
    >
      <path
        d="M4.5 12.8c1.6 1.3 3 2.9 4.3 4.7C11.6 12 15 8 19.5 5.5"
        pathLength={1}
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** An ink seal, stamped beside a milestone message. */
export function InkSeal({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden
      className={cn('size-7 shrink-0 ink-stamp text-sidebar-ribbon', className)}
    >
      <path
        d="M16 2.5l2.6 3.1 4-0.9 1.1 3.9 3.9 1.1-0.9 4 3.1 2.6-3.1 2.6 0.9 4-3.9 1.1-1.1 3.9-4-0.9L16 29.5l-2.6-3.1-4 0.9-1.1-3.9-3.9-1.1 0.9-4L2.2 16l3.1-2.6-0.9-4 3.9-1.1 1.1-3.9 4 0.9z"
        fill="currentColor"
      />
      <path
        d="M10.5 16.4l3.5 3.3 7.5-8"
        fill="none"
        stroke="var(--sidebar)"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Empty-page drawings ------------------------------------------------------------------

export type InkArtName =
  'journal' | 'tasks' | 'groceries' | 'habits' | 'mood' | 'goals' | 'calendar' | 'search';

/** Each drawing is a few strokes in ink, with one touch of ribbon colour (`accent`). */
const ART: Record<InkArtName, { ink: readonly string[]; accent: readonly string[] }> = {
  journal: {
    ink: [
      'M14 22c9-3 19-3 26 2v34c-7-5-17-5-26-2z',
      'M40 24c7-5 17-5 26-2v34c-9-3-19-3-26 2',
      'M20 32c5-1 10-1 14 1M20 40c5-1 10-1 14 1M46 33c4-2 9-2 14-1',
    ],
    accent: ['M56 22v18l-3-3-3 3V23'],
  },
  tasks: {
    ink: [
      'M18 14h40a3 3 0 0 1 3 3v46a3 3 0 0 1-3 3H18a3 3 0 0 1-3-3V17a3 3 0 0 1 3-3z',
      'M24 28h6v6h-6zM24 44h6v6h-6z',
      'M36 31h17M36 47h13',
    ],
    accent: ['M23.5 30.5l2.5 2.5 6-7'],
  },
  groceries: {
    ink: ['M12 30h56l-6 32H18z', 'M26 30l8-16M54 30l-8-16', 'M24 40v14M34 40v14M46 40v14M56 40v14'],
    accent: ['M33 24c2-6 9-8 14-5-2 5-8 8-14 5z'],
  },
  habits: {
    ink: ['M40 66V36', 'M40 46c-12 1-18-6-18-16 11-1 18 5 18 16z', 'M22 66h36'],
    accent: ['M40 38c2-12 10-18 20-18 0 11-8 18-20 18z'],
  },
  mood: {
    ink: ['M40 64a24 24 0 1 0 0-48 24 24 0 0 0 0 48z', 'M31 34v2M49 34v2', 'M30 46c6 6 14 6 20 0'],
    accent: ['M62 14l2 5 5 2-5 2-2 5-2-5-5-2 5-2z'],
  },
  goals: {
    ink: ['M8 64c12-14 22-20 32-20s20 6 32 20', 'M40 44V12'],
    accent: ['M40 13c6 2 10 0 16 2v12c-6-2-10 0-16-2z'],
  },
  calendar: {
    ink: [
      'M14 20h52v44H14z',
      'M14 32h52',
      'M26 14v10M54 14v10',
      'M22 42h6M37 42h6M52 42h6M22 52h6M37 52h6',
    ],
    accent: ['M50 49h10v8H50z'],
  },
  search: {
    ink: ['M35 52a17 17 0 1 0 0-34 17 17 0 0 0 0 34z', 'M47 47l16 16'],
    accent: ['M28 30c2-4 6-6 10-6'],
  },
};

/** A small line drawing that sketches itself when it appears. */
export function InkArt({ name, className }: { name: InkArtName; className?: string }) {
  const art = ART[name];
  const strokes = [
    ...art.ink.map((d) => ({ d, accent: false })),
    ...art.accent.map((d) => ({ d, accent: true })),
  ];
  return (
    <svg
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden
      className={cn('size-20 ink-sketch text-foreground/70', className)}
    >
      {strokes.map((stroke, index) => (
        <path
          key={index}
          d={stroke.d}
          pathLength={1}
          stroke={stroke.accent ? 'var(--primary)' : 'currentColor'}
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ animationDelay: `${index * 140}ms` }}
        />
      ))}
    </svg>
  );
}
