import { describe, expect, it } from 'vitest';
import { detectPlatform } from './detect';

const media = (matches: boolean) => () => ({ matches });

describe('detectPlatform', () => {
  it('detects a browser tab', () => {
    expect(detectPlatform({ capacitorPlatform: 'web', matchMedia: media(false) })).toEqual({
      kind: 'web',
      isNative: false,
      isInstalledPwa: false,
    });
  });

  it('detects an installed PWA', () => {
    expect(
      detectPlatform({ capacitorPlatform: 'web', matchMedia: media(true) }).isInstalledPwa,
    ).toBe(true);
    expect(
      detectPlatform({ capacitorPlatform: 'web', navigatorStandalone: true }).isInstalledPwa,
    ).toBe(true);
  });

  it('detects the Android shell and never reports it as a PWA', () => {
    const info = detectPlatform({ capacitorPlatform: 'android', matchMedia: media(true) });
    expect(info).toEqual({ kind: 'android', isNative: true, isInstalledPwa: false });
  });

  it('treats unknown platforms as web', () => {
    expect(detectPlatform({ capacitorPlatform: 'electron' }).kind).toBe('web');
  });
});
