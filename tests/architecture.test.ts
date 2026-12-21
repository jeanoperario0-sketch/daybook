import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Package boundaries. Each package may depend only on the workspace packages
 * listed here, which keeps the domain free of UI and platform code.
 * Changing this table is an architecture decision: record it in ARCHITECTURE.md.
 */
const allowed: Record<string, readonly string[]> = {
  '@daybook/core': [],
  '@daybook/repositories': ['@daybook/core'],
  // storage appears only in application's test helpers (src/testing.ts).
  '@daybook/application': [
    '@daybook/core',
    '@daybook/repositories',
    '@daybook/security',
    '@daybook/database',
    '@daybook/storage',
  ],
  '@daybook/database': [
    '@daybook/core',
    '@daybook/repositories',
    '@daybook/security',
    '@daybook/storage',
  ],
  '@daybook/security': ['@daybook/core', '@daybook/storage'],
  '@daybook/storage': ['@daybook/core'],
  '@daybook/platform': [
    '@daybook/core',
    '@daybook/storage',
    '@daybook/security',
    '@daybook/database',
  ],
  '@daybook/ui': [],
  // Features read lock state and journal data through application. They use repositories for
  // query and result types only, and security only for PIN validation and recovery-key formatting.
  '@daybook/features': [
    '@daybook/core',
    '@daybook/application',
    '@daybook/repositories',
    '@daybook/security',
    '@daybook/ui',
  ],
};

const root = resolve(import.meta.dirname, '..');
const packagesDir = join(root, 'packages');

const manifests = readdirSync(packagesDir).map((folder) => {
  const manifest = JSON.parse(readFileSync(join(packagesDir, folder, 'package.json'), 'utf8')) as {
    name: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  return manifest;
});

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(join(dir, entry.name))
      : /\.(ts|tsx)$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );

describe('package boundaries', () => {
  it('knows every package', () => {
    expect(manifests.map((m) => m.name).sort()).toEqual(Object.keys(allowed).sort());
  });

  it.each(manifests)('$name declares only allowed workspace dependencies', (manifest) => {
    const declared = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter(
      (name) => name.startsWith('@daybook/'),
    );
    for (const dependency of declared) {
      expect(allowed[manifest.name], `${manifest.name} must not depend on ${dependency}`).toContain(
        dependency,
      );
    }
  });

  it.each(manifests)('$name imports only allowed workspace packages', (manifest) => {
    const folder = manifest.name.replace('@daybook/', '');
    for (const file of sourceFiles(join(packagesDir, folder, 'src'))) {
      const imports = [...readFileSync(file, 'utf8').matchAll(/from '(@daybook\/[a-z-]+)/g)].map(
        (match) => match[1]!,
      );
      for (const imported of imports) {
        expect(allowed[manifest.name], `${file} imports ${imported}`).toContain(imported);
      }
    }
  });

  it('keeps the core domain free of React, Capacitor and browser storage', () => {
    for (const file of sourceFiles(join(packagesDir, 'core', 'src'))) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/from '(react|@capacitor\/)/);
      expect(source).not.toMatch(/localStorage|document\./);
    }
  });
});
