import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Release bookkeeping that must stay in step: one version, its build number,
 * the changelog and release notes, and the Android identity.
 */
const root = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const json = (path: string) => JSON.parse(read(path)) as { version: string };

const version = json('apps/web/package.json').version;

describe('release versioning', () => {
  it('uses one semantic version for the repository and the app', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(json('package.json').version).toBe(version);
  });

  it('records the version in the changelog and the release notes', () => {
    expect(read('CHANGELOG.md')).toContain(`## [${version}]`);
    expect(read('RELEASE_NOTES.md')).toContain(`# Daybook ${version}`);
  });

  it('computes the same build number for the web app and Android', () => {
    // Both read apps/web/package.json and use major × 10000 + minor × 100 + patch.
    expect(read('apps/web/vite.config.ts')).toContain('major * 10_000 + minor * 100 + patch');
    const gradle = read('apps/web/android/app/build.gradle');
    expect(gradle).toContain("file('../../package.json')");
    expect(gradle).toContain('major * 10000 + minor * 100 + patch');
    expect(gradle).toContain('versionCode appVersionCode');
  });

  it('keeps the Android application id the same everywhere', () => {
    const id = /appId: '([^']+)'/.exec(read('apps/web/capacitor.config.ts'))?.[1];
    expect(id).toBe('io.github.jeanoperario0_sketch.daybook');
    expect(read('apps/web/android/app/build.gradle')).toContain(`applicationId "${id}"`);
  });

  it('never commits signing secrets', () => {
    const ignore = read('.gitignore');
    for (const pattern of ['*.jks', '*.keystore', 'keystore.properties']) {
      expect(ignore).toContain(pattern);
    }
  });
});
