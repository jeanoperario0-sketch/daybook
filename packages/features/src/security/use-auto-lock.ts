import { AutoLockTimer } from '@daybook/application';
import { useEffect, useRef } from 'react';
import { useLockSnapshot, useServices } from '../shared/services-context';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/** Locks after the chosen idle time; background time counts as idle. */
export function useAutoLock(active: boolean) {
  const { lock } = useServices().app;
  const { autoLockMinutes } = useLockSnapshot();
  const minutes = useRef(autoLockMinutes);

  useEffect(() => {
    minutes.current = autoLockMinutes;
  }, [autoLockMinutes]);

  useEffect(() => {
    if (!active) return;
    const timer = new AutoLockTimer({
      timeoutMs: () => minutes.current * 60_000,
      onExpire: () => void lock.lock('idle'),
    });
    const onActivity = () => timer.activity();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') timer.check();
    };
    timer.start();
    for (const event of ACTIVITY_EVENTS)
      window.addEventListener(event, onActivity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      timer.stop();
      for (const event of ACTIVITY_EVENTS)
        window.removeEventListener(event, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, lock]);
}
