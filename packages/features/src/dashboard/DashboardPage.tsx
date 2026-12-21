import { dayOfYear, daysInYear, systemClock } from '@daybook/core';
import { Card } from '@daybook/ui';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { featureModules } from '../registry';

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });

export default function DashboardPage() {
  const today = useMemo(() => systemClock.now(), []);
  const areas = featureModules.filter((module) => module.id !== 'dashboard');

  return (
    <div className="w-full max-w-5xl">
      <header className="mb-10 border-b pb-8">
        <p className="font-mono text-sm tracking-widest text-primary uppercase">
          {weekday.format(today)}
        </p>
        <h1 className="mt-2 font-display text-5xl leading-none md:text-7xl">
          {dayMonth.format(today)}
        </h1>
        <p className="mt-4 font-mono text-sm text-muted-foreground">
          Day {dayOfYear(today)} of {daysInYear(today)} · {today.getFullYear()}
        </p>
      </header>

      <h2 className="mb-4 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Your daybook
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {areas.map(({ id, path, title, summary, icon: Icon }) => (
          <li key={id}>
            <Card className="h-full transition-colors hover:border-primary/60">
              <Link
                to={path}
                className="flex h-full gap-4 rounded-xl p-5 focus-visible:outline-offset-0"
              >
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                <span>
                  <span className="block font-bold">{title}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{summary}</span>
                </span>
              </Link>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
