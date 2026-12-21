import { Card } from '@daybook/ui';
import type { LucideIcon } from 'lucide-react';

interface FeaturePlaceholderProps {
  title: string;
  summary: string;
  icon: LucideIcon;
  /** What a person will be able to do here, in plain words. */
  upcoming: readonly string[];
}

/** Holding page for an area whose functionality arrives in a later phase. */
export function FeaturePlaceholder({
  title,
  summary,
  icon: Icon,
  upcoming,
}: FeaturePlaceholderProps) {
  return (
    <div className="w-full max-w-3xl">
      <header className="mb-8">
        <h1 className="font-display text-4xl leading-tight md:text-5xl">{title}</h1>
        <p className="mt-3 max-w-prose text-lg text-muted-foreground">{summary}</p>
      </header>

      <Card className="flex flex-col gap-5 p-6 sm:flex-row sm:items-start">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-muted text-primary">
          <Icon className="size-6" aria-hidden />
        </span>
        <div>
          <p className="font-bold">Not open yet</p>
          <p className="mt-1 text-muted-foreground">
            {title} arrives in a later release. When it does, you will be able to:
          </p>
          <ul className="mt-3 grid gap-1.5">
            {upcoming.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden className="mt-2.5 h-px w-3 shrink-0 bg-primary" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </Card>
    </div>
  );
}
