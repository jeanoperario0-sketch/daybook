import {
  addDays,
  datesBetween,
  endOfMonth,
  MOOD_LABELS,
  MOOD_LEVELS,
  MOOD_NOTE_MAX,
  moodLabelFor,
  parseLocalDate,
  startOfIsoWeek,
  type LocalDate,
  type MoodEntry,
  type MoodLevel,
  type MoodSummary,
} from '@daybook/core';
import {
  Button,
  cn,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@daybook/ui';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  addMonths,
  formatLong,
  fromLocalDate,
  monthKey,
  monthStart,
  monthYear,
  parseMonthKey,
  timeOfDay,
  today as todayDate,
} from '../journal/dates';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel, plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { MoodGlyph, MoodScale } from '../shared/tracking-visuals';
import { useLiveQuery, useMoods } from '../shared/use-journal-query';
import { moodModule } from './module';
import { MoodTrend } from './MoodTrend';

const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });

/** Logs or changes the mood of one day. Used for today and, in a sheet, for earlier days. */
function MoodForm({
  date,
  entry,
  onSaved,
}: {
  date: LocalDate;
  entry: MoodEntry | undefined;
  onSaved?: (() => void) | undefined;
}) {
  const moods = useMoods();
  const toast = useToast();
  const [mood, setMood] = useState<MoodLevel | null>(entry?.mood ?? null);
  const [note, setNote] = useState(entry?.note ?? '');
  const [shown, setShown] = useState(entry);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const noteId = useId();

  // A mood saved elsewhere for this day replaces what the form shows.
  if (entry?.id !== shown?.id || (entry && shown && entry.version > shown.version)) {
    setShown(entry);
    setMood(entry?.mood ?? null);
    setNote(entry?.note ?? '');
  }

  const dirty = mood !== (entry?.mood ?? null) || note.trim() !== (entry?.note ?? '');

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (mood === null) return setError('Choose a mood.');
    setBusy(true);
    const result = await moods.log(date, mood, note, entry?.version ?? null);
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    setError(null);
    toast({ message: entry ? 'Mood updated.' : `Logged “${MOOD_LABELS[mood]}”.` });
    onSaved?.();
  };

  return (
    <form onSubmit={(event) => void save(event)} noValidate className="grid gap-4">
      <MoodScale
        value={mood}
        onChange={(level) => {
          setMood(level);
          setError(null);
        }}
        label={`Mood for ${formatLong(date)}`}
      />
      <div>
        <label htmlFor={noteId} className={fieldLabel}>
          Note <span className="normal-case">(optional)</span>
        </label>
        <textarea
          id={noteId}
          value={note}
          maxLength={MOOD_NOTE_MAX}
          rows={2}
          onChange={(event) => setNote(event.target.value)}
          placeholder="What shaped the day?"
          className={cn(field, 'h-auto w-full resize-y py-2 leading-relaxed')}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || (!!entry && !dirty)}>
          {entry ? 'Save changes' : 'Log mood'}
        </Button>
        {entry && (
          <span className="font-mono text-xs text-muted-foreground">
            {entry.version > 1 ? 'Changed' : 'Logged'} at{' '}
            {timeOfDay.format(new Date(entry.updatedAt))}
          </span>
        )}
      </div>
    </form>
  );
}

/** Timestamped notes under the day's mood. They never replace it and are left out of summaries. */
function Observations({ entry }: { entry: MoodEntry }) {
  const moods = useMoods();
  const toast = useToast();
  const list = useLiveQuery([moods], () => moods.observations(entry.id), [entry.id]);
  const [adding, setAdding] = useState(false);
  const [mood, setMood] = useState<MoodLevel | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const result = await moods.addObservation(entry.id, mood, note);
    if (!result.ok) return setError(result.error.message);
    setNote('');
    setMood(null);
    setError(null);
    setAdding(false);
    toast({ message: 'Note added.' });
  };

  return (
    <section aria-labelledby="mood-later" className="mt-8">
      <div className="flex items-baseline justify-between gap-4">
        <h3 id="mood-later" className={sectionLabel}>
          Later in the day
        </h3>
        {!adding && (
          <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Add a note
          </Button>
        )}
      </div>
      {list.status === 'error' && (
        <ErrorState message="Notes for this day could not be loaded." onRetry={list.retry} />
      )}
      {list.data && list.data.length > 0 && (
        <ul className="mt-2 divide-y border-y" aria-label="Notes later in the day">
          {list.data.map((observation) => (
            <li
              key={observation.id}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-3 py-2"
            >
              <span className="font-mono text-sm">
                {timeOfDay.format(new Date(observation.observedAt))}
              </span>
              <span className="min-w-0">
                {observation.mood !== null && (
                  <span className="mr-2 inline-flex items-center gap-1.5 font-bold">
                    <MoodGlyph level={observation.mood} /> {MOOD_LABELS[observation.mood]}
                  </span>
                )}
                <span className="break-words">{observation.note}</span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Remove this note"
                onClick={() => void moods.removeObservation(observation.id)}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {list.data?.length === 0 && !adding && (
        <p className="mt-1 text-sm text-muted-foreground">
          Something changed? Add a note. Today's mood stays as logged.
        </p>
      )}
      {adding && (
        <form
          onSubmit={(event) => void add(event)}
          className="mt-3 grid gap-3 rounded-xl border bg-card p-4"
          noValidate
        >
          <p className="text-sm text-muted-foreground">
            Mood right now <span className="font-mono text-xs">(optional)</span>
          </p>
          <MoodScale value={mood} onChange={setMood} label="Mood right now" />
          <label htmlFor={noteId} className="sr-only">
            Note
          </label>
          <textarea
            id={noteId}
            value={note}
            maxLength={MOOD_NOTE_MAX}
            rows={2}
            onChange={(event) => setNote(event.target.value)}
            placeholder="What happened?"
            className={cn(field, 'h-auto w-full resize-y py-2')}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit">Add note</Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Days at each level as short ink bars, with the count written beside each. */
function SummaryBlock({ title, summary }: { title: string; summary: MoodSummary | undefined }) {
  const max = Math.max(1, ...MOOD_LEVELS.map((level) => summary?.counts[level] ?? 0));
  return (
    <div className="rounded-xl border bg-card p-4">
      <h3 className={sectionLabel}>{title}</h3>
      {!summary ? (
        <LoadingLines lines={1} className="mt-3" />
      ) : summary.average === null ? (
        <p className="mt-3 text-sm text-muted-foreground">No moods logged.</p>
      ) : (
        <>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-3xl">{moodLabelFor(summary.average)}</span>
            <span className="font-mono text-sm text-muted-foreground">
              avg {summary.average.toFixed(1)} of 5
            </span>
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            {plural(summary.days, 'day', 'days')} logged
          </p>
          <dl className="mt-3 grid gap-1">
            {[...MOOD_LEVELS].reverse().map((level) => (
              <div
                key={level}
                className="grid grid-cols-[4.5rem_minmax(0,1fr)_1.5rem] items-center gap-2"
              >
                <dt className="font-mono text-[0.6875rem] text-muted-foreground">
                  {MOOD_LABELS[level]}
                </dt>
                <dd className="contents">
                  <span className="h-2 rounded-r-[3px] bg-muted">
                    {summary.counts[level] > 0 && (
                      <span
                        className="block h-full rounded-r-[3px] bg-foreground/80"
                        style={{ width: `${(summary.counts[level] / max) * 100}%` }}
                      />
                    )}
                  </span>
                  <span className="text-right font-mono text-xs">{summary.counts[level]}</span>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

/** `/mood`: log today's mood, read the month's trend, summaries and history. */
export default function MoodPage() {
  const moods = useMoods();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const today = todayDate();
  const month = parseMonthKey(params.get('month')) ?? monthStart(today);
  const monthLast = endOfMonth(month);
  const [editing, setEditing] = useState<LocalDate | null>(null);
  const [pickDate, setPickDate] = useState<string>(addDays(today, -1));
  const pickId = useId();

  // null: loaded, and no mood yet; undefined: not loaded yet.
  const todayEntry = useLiveQuery(
    [moods],
    () => moods.forDay(today).then((entry) => entry ?? null),
    [today],
  );
  const monthEntries = useLiveQuery([moods], () => moods.range(month, monthLast), [month]);
  const weekStart = startOfIsoWeek(today);
  const weekSummary = useLiveQuery([moods], () => moods.summary(weekStart, addDays(weekStart, 6)), [
    weekStart,
  ]);
  const monthSummary = useLiveQuery([moods], () => moods.summary(month, monthLast), [month]);
  const editingEntry = useLiveQuery(
    [moods],
    () => (editing ? moods.forDay(editing).then((entry) => entry ?? null) : Promise.resolve(null)),
    [editing],
  );

  const days = datesBetween(month, monthLast);
  const isCurrentMonth = monthKey(month) === monthKey(today);
  const monthName = monthYear.format(fromLocalDate(month));
  const history = [...(monthEntries.data ?? [])].reverse();

  const remove = async (entry: MoodEntry) => {
    const result = await moods.remove(entry.id);
    if (!result.ok) return toast({ message: result.error.message });
    setEditing(null);
    toast({
      message: `Removed the mood for ${formatLong(entry.date)}.`,
      action: {
        label: 'Undo',
        run: () =>
          void moods.restore(entry.id).then((restored) => {
            if (!restored.ok) toast({ message: restored.error.message });
          }),
      },
    });
  };

  return (
    <div className="w-full max-w-5xl">
      <header className="mb-8">
        <h1 className="font-display text-4xl leading-tight md:text-5xl">{moodModule.title}</h1>
        <p className="mt-3 max-w-prose text-lg text-muted-foreground">
          One mood a day. Change it any time that day; add notes for anything after.
        </p>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-14">
        <section aria-labelledby="mood-today" aria-busy={todayEntry.status === 'loading'}>
          <p className="font-mono text-xs tracking-widest text-primary uppercase">Today</p>
          <h2 id="mood-today" className="mt-1 mb-5 font-display text-2xl">
            {todayEntry.data ? 'How today is going' : 'How is today?'}
          </h2>
          {todayEntry.status === 'error' ? (
            <ErrorState message="Today's mood could not be loaded." onRetry={todayEntry.retry} />
          ) : todayEntry.data === undefined ? (
            <LoadingLines lines={2} />
          ) : (
            <>
              <MoodForm key={today} date={today} entry={todayEntry.data ?? undefined} />
              {todayEntry.data && <Observations entry={todayEntry.data} />}
            </>
          )}
        </section>

        <aside aria-label="Summaries" className="grid content-start gap-4">
          <SummaryBlock title="This week" summary={weekSummary.data} />
          <SummaryBlock
            title={isCurrentMonth ? 'This month' : monthName}
            summary={monthSummary.data}
          />
        </aside>
      </div>

      <section aria-labelledby="mood-month" className="mt-14">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 id="mood-month" className="mr-auto font-display text-2xl" aria-live="polite">
            {monthName}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous month"
            onClick={() => setParams({ month: monthKey(addMonths(month, -1)) }, { replace: true })}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isCurrentMonth}
            onClick={() => setParams({}, { replace: true })}
          >
            This month
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next month"
            disabled={isCurrentMonth}
            onClick={() => setParams({ month: monthKey(addMonths(month, 1)) }, { replace: true })}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>

        {monthEntries.status === 'error' ? (
          <ErrorState
            message="Moods for this month could not be loaded."
            onRetry={monthEntries.retry}
          />
        ) : (
          <div aria-busy={monthEntries.status === 'loading'}>
            <h3 className={cn(sectionLabel, 'mb-3')}>Trend</h3>
            <MoodTrend
              days={days}
              entries={monthEntries.data ?? []}
              today={today}
              label={`Moods in ${monthName}`}
            />

            <div className="mt-10 flex flex-wrap items-end justify-between gap-3">
              <h3 className={sectionLabel}>History</h3>
              <form
                className="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const date = parseLocalDate(pickDate);
                  if (date && date <= today) setEditing(date);
                }}
              >
                <div>
                  <label htmlFor={pickId} className={fieldLabel}>
                    Another day
                  </label>
                  <input
                    id={pickId}
                    type="date"
                    value={pickDate}
                    max={today}
                    onChange={(event) => setPickDate(event.target.value)}
                    className={cn(field, 'font-mono')}
                  />
                </div>
                <Button type="submit" variant="outline">
                  Log or change
                </Button>
              </form>
            </div>
            {monthEntries.data && history.length === 0 ? (
              <div className="mt-3">
                <EmptyState title="No moods logged this month." art="mood">
                  Pick a day above to fill in one you missed.
                </EmptyState>
              </div>
            ) : (
              <ul className="mt-3 divide-y border-y" aria-label={`Moods in ${monthName}`}>
                {history.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      onClick={() => setEditing(entry.date)}
                      aria-label={`${formatLong(entry.date)}: ${MOOD_LABELS[entry.mood]}${entry.note ? `. ${entry.note}` : ''}. Change`}
                      className="grid w-full grid-cols-[4.5rem_7rem_minmax(0,1fr)] items-baseline gap-3 py-3 text-left hover:bg-accent/60 sm:grid-cols-[6rem_8rem_minmax(0,1fr)]"
                    >
                      <span
                        className={cn(
                          'font-mono text-sm',
                          entry.date === today && 'font-bold text-primary',
                        )}
                      >
                        {dayShort.format(fromLocalDate(entry.date))}
                      </span>
                      <span className="inline-flex items-center gap-2 font-bold">
                        <MoodGlyph level={entry.mood} /> {MOOD_LABELS[entry.mood]}
                      </span>
                      <span className="truncate text-sm text-muted-foreground">
                        {entry.note || '—'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent side="right" className="w-[26rem]">
          <SheetHeader>
            <SheetTitle>Mood for a day</SheetTitle>
            <SheetDescription>{editing ? formatLong(editing) : ''}</SheetDescription>
          </SheetHeader>
          {editing && editingEntry.status === 'ready' && (
            <div className="p-5">
              <MoodForm
                key={editing}
                date={editing}
                entry={editingEntry.data ?? undefined}
                onSaved={() => setEditing(null)}
              />
              {editingEntry.data && (
                <Button
                  variant="ghost"
                  className="mt-6 -ml-3"
                  onClick={() => void remove(editingEntry.data!)}
                >
                  <Trash2 aria-hidden /> Remove this mood
                </Button>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
