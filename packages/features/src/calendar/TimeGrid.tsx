import { MOOD_LABELS, type CalendarEvent, type LocalDate } from '@daybook/core';
import { cn } from '@daybook/ui';
import { useEffect, useRef, type CSSProperties } from 'react';
import { fromLocalDate } from '../journal/dates';
import { MoodGlyph } from '../shared/tracking-visuals';
import { useMinuteOfDay } from './use-minute';
import { eventTimeText, formatHour, layoutDay, type PlacedRecords } from './records';

const HOUR_PX = 48;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const dayLong = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function EventChip({
  event,
  date,
  onEdit,
  className,
  style,
}: {
  event: CalendarEvent;
  date: LocalDate;
  onEdit: (event: CalendarEvent) => void;
  className?: string;
  style?: CSSProperties;
}) {
  const time = eventTimeText(event, date);
  return (
    <button
      type="button"
      onClick={() => onEdit(event)}
      aria-label={`${event.title}, ${time}${event.location ? `, ${event.location}` : ''}. Edit`}
      className={cn(
        'overflow-hidden rounded-[4px] border border-l-[3px] border-foreground/25 border-l-foreground bg-card px-1.5 py-0.5 text-left text-xs leading-tight shadow-xs transition-colors hover:border-foreground/60',
        className,
      )}
      style={style}
    >
      <span className="block truncate font-bold">{event.title}</span>
      <span className="block truncate font-mono text-[0.625rem] text-muted-foreground">{time}</span>
    </button>
  );
}

/**
 * Days as columns against a mono hour ruler, like a diary's day page. Timed
 * events sit at their wall-clock times; all-day events and the day's mood
 * sit above. The current time is a ribbon line across today.
 */
export function TimeGrid({
  days,
  placed,
  today,
  onEdit,
  onNew,
  onPickDay,
}: {
  days: readonly LocalDate[];
  placed: PlacedRecords;
  today: LocalDate;
  onEdit: (event: CalendarEvent) => void;
  onNew: (date: LocalDate, hour: number) => void;
  onPickDay?: ((date: LocalDate) => void) | undefined;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const minute = useMinuteOfDay();
  const columns = `3.25rem repeat(${days.length}, minmax(0, 1fr))`;

  useEffect(() => {
    // Open on the working day rather than at midnight.
    if (scroller.current) scroller.current.scrollTop = HOUR_PX * 7;
  }, []);

  return (
    <div className="overflow-hidden rounded-xl border bg-background">
      <div className="grid border-b" style={{ gridTemplateColumns: columns }}>
        <span />
        {days.map((date) => {
          const allDay = (placed.events.get(date) ?? []).filter((event) => event.allDay);
          const mood = placed.moods.get(date);
          const label = `${dayLong.format(fromLocalDate(date))}${mood ? `, mood ${MOOD_LABELS[mood.mood]}` : ''}`;
          const header = (
            <>
              <span className="font-mono text-[0.6875rem] tracking-widest text-muted-foreground uppercase">
                {weekdayShort.format(fromLocalDate(date))}
              </span>
              <span
                className={cn(
                  'font-display text-xl leading-none',
                  date === today && 'text-primary underline decoration-2 underline-offset-4',
                )}
              >
                {Number(date.slice(8))}
              </span>
            </>
          );
          return (
            <div key={date} className="grid min-w-0 content-start gap-1 border-l p-1.5">
              <div className="flex items-start justify-between gap-1">
                {onPickDay ? (
                  <button
                    type="button"
                    onClick={() => onPickDay(date)}
                    aria-label={`Open ${label}`}
                    aria-current={date === today ? 'date' : undefined}
                    className="grid justify-items-start rounded-md px-1 hover:bg-accent"
                  >
                    {header}
                  </button>
                ) : (
                  <span className="grid justify-items-start px-1">{header}</span>
                )}
                {mood && (
                  <span className="pt-1 text-foreground/80">
                    <MoodGlyph level={mood.mood} />
                  </span>
                )}
              </div>
              {allDay.map((event) => (
                <EventChip key={event.id} event={event} date={date} onEdit={onEdit} />
              ))}
            </div>
          );
        })}
      </div>

      <div ref={scroller} className="relative h-[34rem] overflow-y-auto overscroll-contain">
        <div className="grid" style={{ gridTemplateColumns: columns, height: HOUR_PX * 24 }}>
          <div aria-hidden className="relative">
            {HOURS.slice(1).map((hour) => (
              <span
                key={hour}
                className="absolute right-1.5 -translate-y-1/2 font-mono text-[0.625rem] text-muted-foreground"
                style={{ top: hour * HOUR_PX }}
              >
                {formatHour(hour)}
              </span>
            ))}
          </div>
          {days.map((date) => {
            const spans = layoutDay(placed.events.get(date) ?? [], date);
            return (
              <div key={date} className="relative border-l">
                {HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    onClick={() => onNew(date, hour)}
                    className="absolute inset-x-0 border-t border-border/70 hover:bg-accent/50"
                    style={{ top: hour * HOUR_PX, height: HOUR_PX }}
                  />
                ))}
                {spans.map((span) => (
                  <EventChip
                    key={span.event.id}
                    event={span.event}
                    date={date}
                    onEdit={onEdit}
                    className="absolute"
                    style={{
                      top: (span.start / 60) * HOUR_PX + 1,
                      height: Math.max(22, ((span.end - span.start) / 60) * HOUR_PX - 2),
                      left: `calc(${(span.lane / span.lanes) * 100}% + 2px)`,
                      width: `calc(${100 / span.lanes}% - 4px)`,
                    }}
                  />
                ))}
                {date === today && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-primary"
                    style={{ top: (minute / 60) * HOUR_PX }}
                  >
                    <span className="absolute -top-[3px] -left-1 size-2 rounded-full bg-primary" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
