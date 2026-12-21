import { fixedClock } from '@daybook/core';
import { describe, expect, it } from 'vitest';
import { createApplicationServices } from './services';

describe('createApplicationServices', () => {
  it('uses the injected clock and reports unsupported security', () => {
    const instant = new Date('2026-12-21T00:00:00Z');
    const services = createApplicationServices({
      clock: fixedClock(instant),
      security: { supported: false, reason: 'No Web Crypto' },
    });
    expect(services.clock.now().getTime()).toBe(instant.getTime());
    expect(services.lock.getSnapshot()).toMatchObject({
      status: 'unavailable',
      unavailableReason: 'No Web Crypto',
    });
  });
});
