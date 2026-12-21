import { fixedClock } from '@daybook/core';
import { describe, expect, it } from 'vitest';
import { createApplicationServices } from './services';

describe('createApplicationServices', () => {
  it('uses the injected clock', () => {
    const instant = new Date('2026-12-21T00:00:00Z');
    const services = createApplicationServices({ clock: fixedClock(instant) });
    expect(services.clock.now().getTime()).toBe(instant.getTime());
  });

  it('falls back to the system clock', () => {
    const services = createApplicationServices();
    expect(Math.abs(services.clock.now().getTime() - Date.now())).toBeLessThan(1000);
  });
});
