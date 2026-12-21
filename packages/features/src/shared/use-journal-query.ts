import type {
  BackupService,
  EventService,
  MediaService,
  GoalService,
  GroceryService,
  HabitService,
  JournalService,
  MoodService,
  TodoService,
} from '@daybook/application';
import { useCallback, useEffect, useState, useSyncExternalStore, type DependencyList } from 'react';
import { useServices } from './services-context';

export type QueryState<T> =
  | { readonly status: 'loading'; readonly data: T | undefined }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'error'; readonly data: T | undefined };

/** Anything that reports changes to its data. */
export interface ChangeSource {
  subscribe(listener: () => void): () => void;
  getRevision(): number;
}

export function useJournal(): JournalService {
  return useServices().app.journal;
}

export function useTodos(): TodoService {
  return useServices().app.todos;
}

export function useGroceries(): GroceryService {
  return useServices().app.groceries;
}

export function useMoods(): MoodService {
  return useServices().app.moods;
}

export function useHabits(): HabitService {
  return useServices().app.habits;
}

export function useGoals(): GoalService {
  return useServices().app.goals;
}

export function useEvents(): EventService {
  return useServices().app.events;
}

export function useMedia(): MediaService {
  return useServices().app.media;
}

export function useBackup(): BackupService {
  return useServices().app.backup;
}

const sameInputs = (a: DependencyList, b: DependencyList) =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

interface Settled<T> {
  readonly inputs: DependencyList;
  readonly ok: boolean;
  readonly data: T | undefined;
}

/** Up to eight sources a screen can follow at once (the calendar reads most modules). */
export type ChangeSources = readonly [ChangeSource, ...ChangeSource[]];

/** Sum of the sources' revisions: changes whenever any of them writes. */
function useRevision(sources: ChangeSources): number {
  // Sources are long-lived services; spreading them into fixed slots keeps the callbacks stable.
  const [a, b, c, d, e, f, g, h] = sources;
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = [a, b, c, d, e, f, g, h].map((source) => source?.subscribe(listener));
      return () => {
        for (const stop of stops) stop?.();
      };
    },
    [a, b, c, d, e, f, g, h],
  );
  const read = useCallback(
    () => [a, b, c, d, e, f, g, h].reduce((sum, source) => sum + (source?.getRevision() ?? 0), 0),
    [a, b, c, d, e, f, g, h],
  );
  return useSyncExternalStore(subscribe, read);
}

/**
 * Loads data and reloads it whenever any of the sources changes. Keeps the
 * previous data while reloading, so lists do not flash.
 */
export function useLiveQuery<T>(
  sources: ChangeSources,
  load: () => Promise<T>,
  deps: DependencyList,
): QueryState<T> & { readonly retry: () => void } {
  const revision = useRevision(sources);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const inputs = [...sources, revision, attempt, ...deps];

  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setSettled({ inputs, ok: true, data }),
      () => current && setSettled((previous) => ({ inputs, ok: false, data: previous?.data })),
    );
    return () => {
      current = false;
    };
    // `inputs` lists everything `load` depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, inputs);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  if (!settled || !sameInputs(settled.inputs, inputs)) {
    return { status: 'loading', data: settled?.data, retry };
  }
  return settled.ok
    ? { status: 'ready', data: settled.data as T, retry }
    : { status: 'error', data: settled.data, retry };
}

/** Journal data that reloads whenever journal data changes anywhere in the app. */
export function useJournalQuery<T>(
  load: (journal: JournalService) => Promise<T>,
  deps: DependencyList,
): QueryState<T> & { readonly retry: () => void } {
  const journal = useJournal();
  return useLiveQuery([journal], () => load(journal), deps);
}

export function useTodoQuery<T>(
  load: (todos: TodoService) => Promise<T>,
  deps: DependencyList,
): QueryState<T> & { readonly retry: () => void } {
  const todos = useTodos();
  return useLiveQuery([todos], () => load(todos), deps);
}

export function useGroceryQuery<T>(
  load: (groceries: GroceryService) => Promise<T>,
  deps: DependencyList,
): QueryState<T> & { readonly retry: () => void } {
  const groceries = useGroceries();
  return useLiveQuery([groceries], () => load(groceries), deps);
}
