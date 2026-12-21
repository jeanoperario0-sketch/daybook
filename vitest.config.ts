import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each workspace package is a test project; apps/web brings its own jsdom config.
    projects: [
      'packages/*',
      'apps/web/vitest.config.ts',
      { test: { name: 'architecture', include: ['tests/**/*.test.ts'] } },
    ],
    coverage: { provider: 'v8', include: ['packages/*/src/**', 'apps/web/src/**'] },
  },
});
