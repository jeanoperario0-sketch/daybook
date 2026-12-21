import type { JournalService } from '@daybook/application';
import { useCallback, useEffect, useState, useSyncExternalStore, type DependencyList } from 'react';
import { useServices } from './services-context';

export type QueryState<T> =
  | { readonly status: 'loading'; readonly data: T | undefined }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'error'; readonly data: T | undefined };

export function useJournal(): JournalService {
  return useServices().app.journal;
}

const sameInputs = (a: DependencyList, b: DependencyList) =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

interface Settled<T> {
  readonly inputs: DependencyList;
  readonly ok: boolean;
  readonly data: T | undefined;
}

/**
 * Loads journal data and reloads it whenever journal data changes anywhere in
 * the app. Keeps the previous data while reloading, so lists do not flash.
 */
export function useJournalQuery<T>(
  load: (journal: JournalService) => Promise<T>,
  deps: DependencyList,
): QueryState<T> & { readonly retry: () => void } {
  const journal = useJournal();
  const revision = useSyncExternalStore(journal.subscribe, journal.getRevision);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const inputs = [journal, revision, attempt, ...deps];

  useEffect(() => {
    let current = true;
    load(journal).then(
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
