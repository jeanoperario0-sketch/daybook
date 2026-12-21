import { describe, expect, it } from 'vitest';
import { featureForPath, featureModules, featuresInGroup } from './registry';

describe('feature registry', () => {
  it('registers the nine Daybook areas with unique ids and paths', () => {
    expect(featureModules.map((module) => module.title)).toEqual([
      'Dashboard',
      'Journal',
      'Calendar',
      'To-Do',
      'Groceries',
      'Mood Tracker',
      'Habits',
      'Goals',
      'Settings',
    ]);
    expect(new Set(featureModules.map((module) => module.id)).size).toBe(featureModules.length);
    expect(new Set(featureModules.map((module) => module.path)).size).toBe(featureModules.length);
  });

  it('keeps the mobile tab bar to four tabs plus "More"', () => {
    expect(featureModules.filter((module) => module.mobileTab)).toHaveLength(4);
  });

  it('matches a URL path to its feature', () => {
    expect(featureForPath('/')?.id).toBe('dashboard');
    expect(featureForPath('/journal')?.id).toBe('journal');
    expect(featureForPath('/journal/2026-12-21')?.id).toBe('journal');
    expect(featureForPath('/journalism')).toBeUndefined();
    expect(featureForPath('/missing')).toBeUndefined();
  });

  it('places settings alone in the system group', () => {
    expect(featuresInGroup('system').map((module) => module.id)).toEqual(['settings']);
  });

  // The first import transforms each page's whole module graph, which is slow on a cold cache.
  it('loads every page and sub-page lazily', { timeout: 60_000 }, async () => {
    for (const module of featureModules) {
      const loaders = [module.loadPage, ...(module.pages ?? []).map((page) => page.loadPage)];
      for (const load of loaders) expect(typeof (await load()).default).toBe('function');
    }
  });
});
