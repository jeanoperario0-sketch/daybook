import type { HabitSummary } from '@daybook/application';
import { habitDayState, MOOD_LABELS, type CalendarEvent, type LocalDate } from '@daybook/core';
import { Button } from '@daybook/ui';
import { Flag, PenLine, Plus, Repeat } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatLong } from '../journal/dates';
import { EntryList } from '../journal/EntryList';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { sectionLabel } from '../shared/styles';
import { DAY_STATE_WORDS } from '../shared/tracking-format';
import { MoodGlyph, TallyMark } from '../shared/tracking-visuals';
import { useJournalQuery } from '../shared/use-journal-query';
import { eventTimeText, type PlacedRecords } from './records';

function Block({ title, children, busy }: { title: string; children: ReactNode; busy?: boolean }) {
  return (
    <div className="mt-8 first:mt-0" aria-busy={busy}>
      <h3 className={sectionLabel}>{title}</h3>
      {children}
    </div>
  );
}

/**
 * Everything dated on one day, read from each module: events, mood, habits,
 * journal entries, tasks, shopping and milestones. Each row links to its
 * own record; nothing is copied into the calendar.
 */
export function DayAgenda({
  date,
  today,
  placed,
  loading,
  habits,
  onEditEvent,
  onNewEvent,
}: {
  date: LocalDate;
  today: LocalDate;
  placed: PlacedRecords;
  loading: boolean;
  habits: readonly HabitSummary[] | undefined;
  onEditEvent: (event: CalendarEvent) => void;
  onNewEvent: (date: LocalDate) => void;
}) {
  const entries = useJournalQuery(
    (journal) => journal.search({ from: date, to: date, sort: 'oldest' }),
    [date],
  );
  const events = placed.events.get(date) ?? [];
  const mood = placed.moods.get(date);
  const dayTasks = placed.due.get(date) ?? [];
  const dayDone = placed.done.get(date) ?? [];
  const dayLists = placed.shopping.get(date) ?? [];
  const milestones = placed.milestones.get(date) ?? [];
  // Habits are a record of days that have come; later days show none.
  const habitRows = (date > today ? [] : (habits ?? []))
    .map((summary) => ({ summary, state: habitDayState(summary.habit, summary.done, date, today) }))
    .filter(({ state }) => state !== 'not-started' && state !== 'off' && state !== 'upcoming');
  const long = formatLong(date);

  return (
    <section aria-labelledby="calendar-day">
      <p className="font-mono text-xs tracking-widest text-primary uppercase">
        {date === today ? 'Today' : date < today ? 'Past day' : 'Coming up'}
      </p>
      <h2 id="calendar-day" className="mt-1 mb-6 font-display text-2xl leading-tight">
        {long}
      </h2>

      <Block title="Events" busy={loading}>
        {events.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nothing planned.</p>
        ) : (
          <ul className="mt-2 divide-y border-y" aria-label={`Events for ${long}`}>
            {events.map((event) => (
              <li key={event.id}>
                <button
                  type="button"
                  onClick={() => onEditEvent(event)}
                  className="grid w-full grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-3 py-2.5 text-left hover:bg-accent/60"
                >
                  <span className="font-mono text-xs">{eventTimeText(event, date)}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{event.title}</span>
                    {event.location && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {event.location}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" className="mt-3" onClick={() => onNewEvent(date)}>
          <Plus aria-hidden /> New event
        </Button>
      </Block>

      <Block title="Mood" busy={loading}>
        {mood ? (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="inline-flex items-center gap-2 font-bold">
              <MoodGlyph level={mood.mood} /> {MOOD_LABELS[mood.mood]}
            </span>
            {mood.note && <span className="text-sm text-muted-foreground">{mood.note}</span>}
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            {date > today ? 'Not yet.' : 'Not logged.'}{' '}
            {date <= today && (
              <Link to="/mood" className="underline">
                {date === today ? 'Log today’s mood' : 'Log it'}
              </Link>
            )}
          </p>
        )}
      </Block>

      {habitRows.length > 0 && (
        <Block title="Habits">
          <ul className="mt-2 divide-y border-y" aria-label={`Habits for ${long}`}>
            {habitRows.map(({ summary, state }) => (
              <li key={summary.habit.id} className="flex items-center gap-3 py-2">
                <TallyMark state={state} size="sm" />
                <Link
                  to={`/habits/${summary.habit.id}`}
                  className="min-w-0 flex-1 truncate hover:underline"
                >
                  {summary.habit.name}
                </Link>
                <span className="font-mono text-xs text-muted-foreground">
                  {DAY_STATE_WORDS[state]}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      <Block title="Journal" busy={entries.status === 'loading'}>
        <div className="mt-2">
          {entries.status === 'error' ? (
            <ErrorState
              message="Entries for this day could not be loaded."
              onRetry={entries.retry}
            />
          ) : !entries.data ? (
            <LoadingLines lines={1} />
          ) : entries.data.entries.length === 0 ? (
            <EmptyState title="No entries on this day." art="calendar" />
          ) : (
            <EntryList entries={entries.data.entries} label={`Entries for ${long}`} compact />
          )}
        </div>
        <Button asChild variant="outline" className="mt-3">
          <Link to={`/journal/new?date=${date}`}>
            <PenLine aria-hidden /> Write an entry for this day
          </Link>
        </Button>
      </Block>

      <Block title="Tasks" busy={loading}>
        {dayTasks.length === 0 && dayDone.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No tasks due on this day.</p>
        ) : (
          <ul className="mt-2 divide-y border-y" aria-label={`Tasks for ${long}`}>
            {dayTasks.map(({ task, projected }) => (
              <li key={`due-${task.id}`} className="flex items-baseline gap-3 py-2.5">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 translate-y-0.5 rounded-[2px] border-2 border-foreground/70"
                />
                <Link to={`/todo/${task.id}`} className="min-w-0 flex-1 truncate hover:underline">
                  {task.title}
                </Link>
                {projected ? (
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                    <Repeat className="size-3" aria-hidden /> Repeats
                  </span>
                ) : (
                  <span className="font-mono text-xs text-muted-foreground">Due</span>
                )}
              </li>
            ))}
            {dayDone.map((completion) => (
              <li key={`done-${completion.id}`} className="flex items-baseline gap-3 py-2.5">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 translate-y-0.5 rounded-[2px] bg-foreground/70"
                />
                <Link
                  to={`/todo/${completion.taskId}`}
                  className="min-w-0 flex-1 truncate text-muted-foreground line-through decoration-1 hover:underline"
                >
                  {completion.taskTitle}
                </Link>
                <span className="font-mono text-xs text-muted-foreground">
                  {completion.outcome === 'skipped' ? 'Skipped' : 'Done'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Button asChild variant="outline" className="mt-3">
          <Link to={`/todo/new?date=${date}`}>
            <Plus aria-hidden /> Add a task for this day
          </Link>
        </Button>
      </Block>

      {milestones.length > 0 && (
        <Block title="Milestones">
          <ul className="mt-2 divide-y border-y" aria-label={`Milestones for ${long}`}>
            {milestones.map(({ milestone, goalTitle }) => (
              <li key={milestone.id} className="flex items-baseline gap-3 py-2.5">
                <Flag className="size-3.5 shrink-0 translate-y-0.5" aria-hidden />
                <Link to={`/goals/${milestone.goalId}`} className="min-w-0 flex-1 hover:underline">
                  <span className="block truncate">{milestone.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{goalTitle}</span>
                </Link>
                <span className="font-mono text-xs text-muted-foreground">
                  {milestone.completedAt ? 'Done' : 'Due'}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      <Block title="Groceries" busy={loading}>
        {dayLists.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No shopping planned. Set a shopping day in a list's settings.
          </p>
        ) : (
          <ul className="mt-2 divide-y border-y" aria-label={`Shopping for ${long}`}>
            {dayLists.map((list) => (
              <li key={list.id} className="flex items-baseline gap-3 py-2.5">
                <span aria-hidden className="size-2 shrink-0 rotate-45 bg-foreground/70" />
                <Link
                  to={`/groceries/${list.id}`}
                  className="min-w-0 flex-1 truncate hover:underline"
                >
                  {list.name}
                </Link>
                <span className="font-mono text-xs text-muted-foreground">
                  {list.purchasedCount}/{list.itemCount} bought
                </span>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </section>
  );
}
