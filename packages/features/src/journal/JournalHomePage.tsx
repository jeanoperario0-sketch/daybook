import type { LocalDate } from '@daybook/core';
import { Button } from '@daybook/ui';
import { ChevronLeft, ChevronRight, PenLine, Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { useJournalQuery } from '../shared/use-journal-query';
import {
  addMonths,
  formatLong,
  fromLocalDate,
  monthEnd,
  monthStart,
  monthYear,
  today as todayDate,
} from './dates';
import { EntryList } from './EntryList';
import { ForeEdge } from './ForeEdge';
import { journalModule } from './module';

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

function SectionTitle({
  id,
  children,
  action,
}: {
  id?: string;
  children: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 id={id} className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
        {children}
      </h2>
      {action}
    </div>
  );
}

function TodayPage({ today }: { today: LocalDate }) {
  const entries = useJournalQuery(
    (journal) => journal.search({ from: today, to: today, sort: 'oldest' }),
    [today],
  );
  return (
    <section aria-labelledby="journal-today" className="rounded-xl border bg-card p-5 md:p-7">
      <p className="font-mono text-xs tracking-widest text-primary uppercase">Today</p>
      <h2 id="journal-today" className="mt-1 font-display text-3xl leading-tight md:text-4xl">
        {formatLong(today)}
      </h2>
      <div className="mt-5" aria-busy={entries.status === 'loading'}>
        {entries.status === 'error' ? (
          <ErrorState message="Today's entries could not be loaded." onRetry={entries.retry} />
        ) : !entries.data ? (
          <LoadingLines lines={1} />
        ) : entries.data.entries.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-muted-foreground">Nothing written today yet.</p>
            <Button asChild>
              <Link to={`/journal/new?date=${today}`}>
                <PenLine aria-hidden /> Write today's entry
              </Link>
            </Button>
          </div>
        ) : (
          <>
            <EntryList entries={entries.data.entries} label="Today's entries" compact />
            <Button asChild variant="outline" className="mt-4">
              <Link to={`/journal/new?date=${today}`}>
                <PenLine aria-hidden /> Add another entry
              </Link>
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

function MonthActivity({ today }: { today: LocalDate }) {
  const [month, setMonth] = useState(() => monthStart(today));
  const activity = useJournalQuery((journal) => journal.activity(month, monthEnd(month)), [month]);
  const days = activity.data?.length ?? 0;
  const entries = activity.data?.reduce((sum, day) => sum + day.count, 0) ?? 0;
  const isCurrent = month === monthStart(today);
  return (
    <section aria-labelledby="journal-month-title">
      <SectionTitle id="journal-month-title">Monthly activity</SectionTitle>
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setMonth(addMonths(month, -1))}
          aria-label="Previous month"
        >
          <ChevronLeft aria-hidden />
        </Button>
        <h3 className="font-bold" aria-live="polite">
          {monthYear.format(fromLocalDate(month))}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setMonth(addMonths(month, 1))}
          disabled={isCurrent}
          aria-label="Next month"
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <div className="mt-3 pb-3">
        {activity.status === 'error' ? (
          <ErrorState
            message="This month's activity could not be loaded."
            onRetry={activity.retry}
          />
        ) : (
          <ForeEdge month={month} activity={activity.data ?? []} today={today} />
        )}
      </div>
      <p className="mt-3 font-mono text-xs text-muted-foreground">
        {activity.data
          ? `${plural(days, 'day', 'days')} written · ${plural(entries, 'entry', 'entries')}`
          : ' '}
      </p>
    </section>
  );
}

export default function JournalHomePage() {
  const today = todayDate();
  const stats = useJournalQuery((journal) => journal.stats(), []);
  const recent = useJournalQuery((journal) => journal.search({ status: 'saved', limit: 6 }), []);
  const drafts = useJournalQuery((journal) => journal.search({ status: 'draft', limit: 5 }), []);
  const favorites = useJournalQuery(
    (journal) => journal.search({ favoritesOnly: true, limit: 5 }),
    [],
  );
  const categories = useJournalQuery((journal) => journal.listCategories(), []);

  const isEmpty = stats.data && stats.data.totalEntries === 0 && stats.data.drafts === 0;

  return (
    <div className="w-full max-w-6xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">{journalModule.title}</h1>
          <p className="mt-2 font-mono text-sm text-muted-foreground" aria-live="polite">
            {stats.data
              ? `${plural(stats.data.totalEntries, 'entry', 'entries')} · ${plural(stats.data.favorites, 'favorite', 'favorites')}${
                  stats.data.drafts ? ` · ${plural(stats.data.drafts, 'draft', 'drafts')}` : ''
                }`
              : ' '}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/journal/entries">
              <Search aria-hidden /> Search entries
            </Link>
          </Button>
          <Button asChild>
            <Link to="/journal/new">
              <PenLine aria-hidden /> New entry
            </Link>
          </Button>
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="grid content-start gap-10">
          <TodayPage today={today} />

          <section aria-labelledby="journal-recent">
            <SectionTitle
              id="journal-recent"
              action={
                recent.data && recent.data.total > recent.data.entries.length ? (
                  <Link
                    to="/journal/entries"
                    className="text-sm font-bold text-primary hover:underline"
                  >
                    All entries
                  </Link>
                ) : undefined
              }
            >
              Recent entries
            </SectionTitle>
            {recent.status === 'error' ? (
              <ErrorState message="Recent entries could not be loaded." onRetry={recent.retry} />
            ) : !recent.data ? (
              <LoadingLines />
            ) : recent.data.entries.length === 0 ? (
              <EmptyState
                title={isEmpty ? 'Your journal is empty.' : 'No saved entries yet.'}
                art="journal"
              >
                {isEmpty
                  ? 'Write your first entry. Everything you write stays encrypted on this device.'
                  : 'Drafts appear on the right until you save them as entries.'}
              </EmptyState>
            ) : (
              <EntryList
                entries={recent.data.entries}
                categories={categories.data ?? []}
                label="Recent entries"
              />
            )}
          </section>
        </div>

        <aside className="grid content-start gap-10" aria-label="Journal overview">
          <MonthActivity today={today} />

          {drafts.data && drafts.data.total > 0 && (
            <section>
              <SectionTitle>Drafts</SectionTitle>
              <EntryList entries={drafts.data.entries} label="Drafts" compact />
            </section>
          )}

          <section>
            <SectionTitle
              action={
                favorites.data && favorites.data.total > favorites.data.entries.length ? (
                  <Link
                    to="/journal/entries?favorites=1"
                    className="text-sm font-bold text-primary hover:underline"
                  >
                    All favorites
                  </Link>
                ) : undefined
              }
            >
              Favorites
            </SectionTitle>
            {favorites.status === 'error' ? (
              <ErrorState message="Favorites could not be loaded." onRetry={favorites.retry} />
            ) : !favorites.data ? (
              <LoadingLines lines={2} />
            ) : favorites.data.entries.length === 0 ? (
              <EmptyState title="No favorites yet.">
                Mark an entry with the star to keep it here.
              </EmptyState>
            ) : (
              <EntryList entries={favorites.data.entries} label="Favorite entries" compact />
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
