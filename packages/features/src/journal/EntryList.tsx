import type { JournalCategory } from '@daybook/core';
import type { JournalEntrySummary } from '@daybook/repositories';
import { cn } from '@daybook/ui';
import { Star } from 'lucide-react';
import { Link } from 'react-router';
import { fromLocalDate, longDate, weekdayShort } from './dates';
import { Snippet } from './StructuredText';

interface EntryListProps {
  entries: readonly JournalEntrySummary[];
  categories?: readonly JournalCategory[];
  /** Accessible name for the list. */
  label: string;
  /** Compact rows (no tags or category line). */
  compact?: boolean;
}

/**
 * Entries as a ledger: the day in a mono column on the left, the writing on
 * the right. The whole row opens the entry.
 */
export function EntryList({ entries, categories = [], label, compact = false }: EntryListProps) {
  const categoryName = (id: string | null) =>
    categories.find((category) => category.id === id)?.name;
  return (
    <ul aria-label={label} className="divide-y border-y">
      {entries.map((entry) => {
        const date = fromLocalDate(entry.entryDate);
        const category = categoryName(entry.categoryId);
        const meta = [
          entry.status === 'draft' ? 'Draft' : null,
          category ?? null,
          ...(compact ? [] : entry.tags.map((tag) => `#${tag.name}`)),
        ].filter(Boolean);
        return (
          <li key={entry.id}>
            <Link
              to={`/journal/${entry.id}`}
              className="group grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-4 py-4 focus-visible:outline-offset-[-2px]"
            >
              <span className="text-center font-mono leading-none" aria-hidden>
                <span className="block text-2xl text-foreground">{date.getDate()}</span>
                <span className="mt-1 block text-[0.6875rem] tracking-widest text-muted-foreground uppercase">
                  {weekdayShort.format(date)}
                </span>
              </span>
              <span className="min-w-0">
                <span className="flex items-start gap-2">
                  <span className="sr-only">{longDate.format(date)}: </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate font-bold group-hover:underline group-hover:decoration-primary group-hover:underline-offset-4',
                      !entry.title && 'font-normal text-muted-foreground italic',
                    )}
                  >
                    {entry.title || 'Untitled'}
                  </span>
                  {entry.isFavorite && (
                    <Star
                      className="mt-0.5 size-4 shrink-0 fill-primary text-primary"
                      aria-label="Favorite"
                    />
                  )}
                </span>
                {(entry.snippet || entry.excerpt) && (
                  <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">
                    {entry.snippet ? <Snippet text={entry.snippet} /> : entry.excerpt}
                  </span>
                )}
                {meta.length > 0 && (
                  <span className="mt-2 block font-mono text-xs text-muted-foreground">
                    {meta.map((item, index) => (
                      <span key={index} className={cn(item === 'Draft' && 'text-primary')}>
                        {index > 0 && ' · '}
                        {item}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
