import { useSyncExternalStore } from 'react';

const subscribeMinute = (onChange: () => void) => {
  const id = setInterval(onChange, 30_000);
  return () => clearInterval(id);
};
const currentMinute = () => Math.floor(Date.now() / 60_000);

/** Minutes after local midnight, updated every half minute. */
export function useMinuteOfDay(): number {
  const minute = useSyncExternalStore(subscribeMinute, currentMinute);
  const now = new Date(minute * 60_000);
  return now.getHours() * 60 + now.getMinutes();
}
