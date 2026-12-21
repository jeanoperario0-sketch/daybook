/** Class names shared by forms across modules. */
export const field = 'h-10 rounded-md border bg-card px-3 text-sm text-foreground';

export const fieldLabel =
  'mb-1 block font-mono text-[0.6875rem] tracking-widest text-muted-foreground uppercase';

export const chipInput =
  'h-9 rounded-full border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground';

export const sectionLabel = 'font-mono text-xs tracking-widest text-muted-foreground uppercase';

export const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;
