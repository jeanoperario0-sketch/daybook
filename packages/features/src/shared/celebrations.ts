import { useSyncExternalStore } from 'react';

/*
 * The Celebrations setting and the logic behind Daybook's small moments of
 * delight. The drawings themselves are in delight.tsx.
 */

const CELEBRATIONS_KEY = 'daybook:celebrations';

/** Not sensitive, so kept in localStorage like the theme. Default: on. */
const readCelebrations = (): boolean => {
  try {
    return window.localStorage.getItem(CELEBRATIONS_KEY) !== 'off';
  } catch {
    return true;
  }
};

const listeners = new Set<() => void>();
let celebrations = typeof window === 'undefined' ? true : readCelebrations();

const applyCelebrations = () => {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset['celebrations'] = celebrations ? 'on' : 'off';
  }
};
applyCelebrations();

export const celebrationsSetting = {
  get: (): boolean => celebrations,
  set(value: boolean): void {
    celebrations = value;
    try {
      window.localStorage.setItem(CELEBRATIONS_KEY, value ? 'on' : 'off');
    } catch {
      // Storage blocked: the choice lasts for this session only.
    }
    applyCelebrations();
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useCelebrations(): boolean {
  return useSyncExternalStore(celebrationsSetting.subscribe, celebrationsSetting.get, () => true);
}

/** A short tap of the phone's vibration when something is finished. Silent where unsupported. */
export const tapHaptic = (): void => {
  if (!celebrations || typeof navigator === 'undefined') return;
  try {
    navigator.vibrate?.(12);
  } catch {
    // Some browsers refuse vibration outside a user gesture.
  }
};

/** The milestones a run of a habit is marked at: days (or due occurrences), or weeks. */
const MILESTONES = { occurrences: [7, 30, 100, 365], weeks: [4, 12, 26, 52] } as const;

/** The milestone a run has just reached, if any. */
export const reachedMilestone = (
  before: number,
  after: number,
  unit: 'occurrences' | 'weeks',
): number | null => MILESTONES[unit].find((mark) => before < mark && after >= mark) ?? null;

export const milestoneMessage = (name: string, mark: number, unit: 'occurrences' | 'weeks') =>
  unit === 'weeks'
    ? `${mark} weeks in a row: ${name}.`
    : `${mark} ${mark === 1 ? 'time' : 'times'} in a row: ${name}.`;
