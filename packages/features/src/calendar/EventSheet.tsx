import {
  createId,
  EVENT_DESCRIPTION_MAX,
  EVENT_LOCATION_MAX,
  EVENT_TITLE_MAX,
  type CalendarEvent,
  type CalendarEventContent,
  type CalendarEventId,
  type LocalDate,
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
import { Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { field, fieldLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useEvents } from '../shared/use-journal-query';

/** What the sheet edits: an existing event, or a new one starting on a day (and hour). */
export type EventTarget =
  | { readonly kind: 'edit'; readonly event: CalendarEvent }
  | { readonly kind: 'new'; readonly date: LocalDate; readonly hour?: number | undefined };

interface Draft {
  title: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  description: string;
}

const pad = (value: number) => String(value).padStart(2, '0');

const toDraft = (target: EventTarget): Draft => {
  if (target.kind === 'edit') {
    const { event } = target;
    return {
      title: event.title,
      allDay: event.allDay,
      startDate: event.startDate,
      startTime: event.startTime ?? '09:00',
      endDate: event.endDate,
      endTime: event.endTime ?? '10:00',
      location: event.location,
      description: event.description,
    };
  }
  const hour = Math.min(target.hour ?? 9, 22);
  return {
    title: '',
    allDay: false,
    startDate: target.date,
    startTime: `${pad(hour)}:00`,
    endDate: target.date,
    endTime: `${pad(hour + 1)}:00`,
    location: '',
    description: '',
  };
};

const toContent = (draft: Draft): CalendarEventContent => ({
  title: draft.title,
  description: draft.description,
  location: draft.location,
  allDay: draft.allDay,
  startDate: draft.startDate as LocalDate,
  startTime: draft.allDay ? null : draft.startTime,
  endDate: (draft.endDate || draft.startDate) as LocalDate,
  endTime: draft.allDay ? null : draft.endTime,
});

function EventForm({ target, onDone }: { target: EventTarget; onDone: () => void }) {
  const events = useEvents();
  const toast = useToast();
  const [draft, setDraft] = useState(() => toDraft(target));
  const [newId] = useState(() => createId<'calendar-event'>() as CalendarEventId);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ids = {
    title: useId(),
    allDay: useId(),
    startDate: useId(),
    startTime: useId(),
    endDate: useId(),
    endTime: useId(),
    location: useId(),
    description: useId(),
  };
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((old) => {
      const next = { ...old, [key]: value };
      // Moving the start keeps the end on or after it.
      if (key === 'startDate' && next.endDate < next.startDate) next.endDate = next.startDate;
      if (
        key === 'startTime' &&
        next.endDate === next.startDate &&
        next.endTime <= next.startTime
      ) {
        const hour = Math.min(23, Number(next.startTime.slice(0, 2)) + 1);
        next.endTime = `${pad(hour)}:${next.startTime.slice(3, 5)}`;
      }
      return next;
    });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const content = toContent(draft);
    const result =
      target.kind === 'edit'
        ? await events.update(target.event.id, target.event.version, content)
        : await events.create(newId, content);
    setSaving(false);
    if (!result.ok) return setError(result.error.message);
    toast({ message: `Saved “${result.value.title}”.` });
    onDone();
  };

  const remove = async () => {
    if (target.kind !== 'edit') return;
    const { event } = target;
    const result = await events.remove(event.id);
    if (!result.ok) return setError(result.error.message);
    toast({
      message: `Deleted “${event.title}”.`,
      action: { label: 'Undo', run: () => void events.restore(event.id) },
    });
    onDone();
  };

  return (
    <form onSubmit={(event) => void save(event)} noValidate className="grid gap-4 p-5">
      <div>
        <label htmlFor={ids.title} className={fieldLabel}>
          Title
        </label>
        <input
          id={ids.title}
          value={draft.title}
          maxLength={EVENT_TITLE_MAX}
          autoFocus={target.kind === 'new'}
          onChange={(event) => update('title', event.target.value)}
          className={cn(field, 'w-full text-base')}
        />
      </div>
      <label htmlFor={ids.allDay} className="flex items-center gap-2 text-sm">
        <input
          id={ids.allDay}
          type="checkbox"
          checked={draft.allDay}
          onChange={(event) => update('allDay', event.target.checked)}
          className="size-4 accent-foreground"
        />
        All day
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
        <div>
          <label htmlFor={ids.startDate} className={fieldLabel}>
            Starts
          </label>
          <input
            id={ids.startDate}
            type="date"
            value={draft.startDate}
            onChange={(event) => update('startDate', event.target.value)}
            className={cn(field, 'w-full font-mono')}
          />
        </div>
        {!draft.allDay && (
          <div>
            <label htmlFor={ids.startTime} className={fieldLabel}>
              At
            </label>
            <input
              id={ids.startTime}
              type="time"
              value={draft.startTime}
              onChange={(event) => update('startTime', event.target.value)}
              className={cn(field, 'w-full font-mono')}
            />
          </div>
        )}
        <div>
          <label htmlFor={ids.endDate} className={fieldLabel}>
            Ends
          </label>
          <input
            id={ids.endDate}
            type="date"
            value={draft.endDate}
            min={draft.startDate}
            onChange={(event) => update('endDate', event.target.value)}
            className={cn(field, 'w-full font-mono')}
          />
        </div>
        {!draft.allDay && (
          <div>
            <label htmlFor={ids.endTime} className={fieldLabel}>
              At
            </label>
            <input
              id={ids.endTime}
              type="time"
              value={draft.endTime}
              onChange={(event) => update('endTime', event.target.value)}
              className={cn(field, 'w-full font-mono')}
            />
          </div>
        )}
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        Times stay as written, wherever you are.
      </p>
      <div>
        <label htmlFor={ids.location} className={fieldLabel}>
          Place <span className="normal-case">(optional)</span>
        </label>
        <input
          id={ids.location}
          value={draft.location}
          maxLength={EVENT_LOCATION_MAX}
          onChange={(event) => update('location', event.target.value)}
          className={cn(field, 'w-full')}
        />
      </div>
      <div>
        <label htmlFor={ids.description} className={fieldLabel}>
          Notes <span className="normal-case">(optional)</span>
        </label>
        <textarea
          id={ids.description}
          value={draft.description}
          maxLength={EVENT_DESCRIPTION_MAX}
          rows={3}
          onChange={(event) => update('description', event.target.value)}
          className={cn(field, 'h-auto w-full resize-y py-2')}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={saving}>
          {target.kind === 'edit' ? 'Save changes' : 'Add event'}
        </Button>
        {target.kind === 'edit' && (
          <Button type="button" variant="ghost" className="ml-auto" onClick={() => void remove()}>
            <Trash2 aria-hidden /> Delete event
          </Button>
        )}
      </div>
    </form>
  );
}

export function EventSheet({
  target,
  onClose,
}: {
  target: EventTarget | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-[26rem] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{target?.kind === 'edit' ? 'Edit event' : 'New event'}</SheetTitle>
          <SheetDescription>Something happening on your calendar.</SheetDescription>
        </SheetHeader>
        {target && (
          <EventForm
            key={
              target.kind === 'edit'
                ? `${target.event.id}-${target.event.version}`
                : `new-${target.date}-${target.hour}`
            }
            target={target}
            onDone={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
